# Agent Note: Phones are non-owner mobile devices and administration stays with the owner

Status: implemented

English | [中文](2026-12-16-mobile-device-principal-and-owner-administration.zh.md)

## Problem

The fork paired a phone by issuing it an owner browser credential and then limiting administration through a four-endpoint transport reservation. The merged 0.3.0-rc.2 host instead authenticates every credential through `ConnectionAuthentication` providers and decides non-owner access through principal-based `RemoteAccess` policies. Reusing the owner identity would expose every owner-only Remote method and every forwarded waterfall to the phone, while keeping only the endpoint reservation would leave the rest of the owner surface open and create a second authority beside `RemoteAccess`. The phone needs one non-owner principal with an exact server-enforced allowlist, and all administration must stay with the owner.

## Decision

Adopt the upstream `ConnectionAuthentication` provider and Device Hub architecture. `@deepseek-ai/dsh-mob` mounts `MobileDevices`, which registers the paired-device cookie verifier on `connection.authentication` and the `mobile-device` policy on `remoteAccess`. A valid device cookie admits a Peer with principal `{ kind: 'mobile-device', deviceId }` and `interactions: 'answer'`; the operator launch-token provider remains the only owner browser path. Each device's live Peer is bound to Device Hub and disposed on revocation, expiry, or service disposal.

The phone principal has one exact RemoteAccess policy in `packages/bundle/mob/src/access-policy.ts`. It grants user-level chat, Session, Workspace, attachment, user-question, pin, and note actions, including `fileUploads/upload` and the shared exact file-upload route, and denies Host settings writes and opening, plugin, credential, account, MCP, connector, terminal, directory-picker, workspace-file, command-execution, read-aloud, computer-use, schedule, subagent, feedback, share, and `mob/joinUrl` administration. The Gateway evaluates that policy on every call and forwarded event; hiding controls is not the enforcement.

Administration and pairing/device management are owner-server-enforced. `/pair` and `/pair/state` are the only anonymous pairing routes; every other `/pair*` route and every device action checks the admitted Peer's `owner` principal, and a paired phone receives 403. Forwarded waterfalls and `approval/request` stay owner-only in the Gateway; the phone answers user questions through the existing `userQuestions/answer` and `userQuestions/attachWait` Remotes, and no non-owner approval path exists. The phone's allowlist is deliberately narrower than the computer's owner surface.

The web profile keeps the launch-token provider and disables the upstream `remote-connection` row, whose owner QR and anonymous owner pairing would admit another owner browser. Operator pairing remains through `dsh-mob`. The old `connection.reserveOperatorOnly` four-endpoint reservation is removed; the Gateway's RemoteAccess policy is the single permission authority, and exact Fetch routes admit a non-owner only when their own `access` predicate allows it.

The process launch token remains absent from the LAN pairing URL and is not part of the pairing link. Its exchange is admitted only through Connection's transport decision; [browser launch-token authentication](2026-08-24-browser-token-authentication.md) owns the loopback-peer, declared-authority, Cookie-fallthrough, and provider-independence rules. Paired phones continue to authenticate with their device Cookie provider.

A refused device credential does not receive the application shell. A fresh unauthenticated document receives the target 0.3.0 Host's plain 401; the phone's friendly session-required overlay remains for an already-open page whose live connection reports `auth`. The Host does not inject `__DSH_AUTH_REQUIRED__`; a future lightweight mob-owned re-pairing prompt page may be added later without changing core authentication or serving protected application content to unauthenticated devices.

## Alternatives considered

- **Admit the phone as the owner and shadow it with the four-endpoint reservation.** Rejected: the reservation covered only settings writes, while every other owner method and every forwarded waterfall stayed reachable; authority would depend on an endpoint list instead of the caller's principal.
- **Adopt upstream owner QR and anonymous owner pairing.** Rejected: that admits another owner browser; phones remain non-owner paired devices.
- **Give the phone the owner's forwarded waterfalls and approvals.** Rejected: approvals and other forwarded waterfalls stay PC/owner-only; user questions already have explicit Remote endpoints. Adding a phone approval path would extend the Gateway's interaction model beyond this sync.
- **Hide administration controls in the phone UI only.** Rejected: a direct call would still pass; the enforcement belongs at the Gateway and in the exact route predicates.

## Consequences

- A paired phone can use chat, Sessions, Workspaces, uploads, user questions, pins, and notes; it cannot read or change settings, manage plugins, credentials, accounts, MCP, connectors, terminals, workspace files, schedules, shares, or pairing and devices.
- The owner browser signs in with the launch token and keeps pairing and device management; the upstream remote-connection owner login is off by default.
- Revoking, expiring, or disposing a device closes its live Peer and streams; the pairing registry, recycle bin, per-device lifetime, and credential renewal keep their existing owners.
- Exact Fetch routes use their declared access predicates; without a predicate they remain owner-only. File upload is the current non-owner exact route.
- The earlier four-endpoint reservation is preserved as [Remote administration stays with the operator](../../archived/bug-fix/2026-11-09-operator-only-remote-administration.md); this note supersedes its transport mechanism with principal-based policy.

## Testing

Focused verification: `packages/bundle/mob/tests` (17 files, 175 tests) covers device admission, revocation, expiry, restore, and re-pairing; connection and `frontend-static` source and test typechecks passed; the connection, authentication-token, and frontend-static README sidecars were consistent. The `frontend-static` real-composition suite covers a declared LAN authority serving the shell only to a provider-admitted non-owner device Peer, plain 401/403 with no shell or boot fact for anonymous or untrusted requests, and 401 after revocation. Launch-token transport tests are recorded in [browser launch-token authentication](2026-08-24-browser-token-authentication.md).

## Future direction

Not implemented in this upgrade. A cloud relay is expected to unify terminal and host access, with LAN direct mode retired progressively. That work must preserve current device authorization, permission isolation, and phone interactions; network transport and device authentication remain decoupled, and new code must not add dependencies on LAN IPs, MAC addresses, or network topology. Existing direct-mode LAN facts stay current until then.

## Related

- [Phone device pairing](../feature/2026-09-12-phone-device-pairing.md) — the pairing handshake, registry, and device cookies.
- [Phone access in the web profile](2026-09-12-phone-access-in-the-web-profile.md) — the profile entry point and pairing panel.
- [Connect-phone settings page and saved bind policy](../feature/2026-11-08-connect-phone-page-and-bind-policy.md) — the operator page for the bind policy and device actions.
- [Peer principals and method-level Remote access](2026-10-12-peer-principal-and-remote-access.md) — the policy layer this principal uses.
- [Peer-based authentication Providers](2026-11-07-browser-authentication-providers.md) — the provider registry that admits the phone.
- [Browser launch-token authentication](2026-08-24-browser-token-authentication.md) — the launch-token exchange transport and Cookie rules.
- [Peer-scoped connect handshake](2026-10-09-operator-scoped-connect-handshake.md) — browser, API, and device Peer ownership.
- [Device Hub](../../../../packages/host/device-hub/README.md) — the authenticated device directory.
