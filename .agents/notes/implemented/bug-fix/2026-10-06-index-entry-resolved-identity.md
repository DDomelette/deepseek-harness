# Agent Note: The index entry is identified by the file it resolves to

Status: implemented

English | [中文](2026-10-06-index-entry-resolved-identity.zh.md)

## Problem

The fallback's synchronous `auth` selector decided whether a request names the application shell by comparing the resolved request path against the configured index path as strings: `target === distRoot || target === distIndex`. On a case-insensitive volume — NTFS and a default APFS, which are the platforms `dsh web` ships on — `/INDEX.html` names the same file as `/index.html` while comparing unequal, so the selector answered `anonymous` and the request fell into the public static branch. The file was read case-insensitively and served as `200 text/html`, bypassing the authenticated index entry and Connection's browser admission. The recorded run on this machine returned `200` with the raw shell for `/INDEX.html` where `/index.html` receives WebServer's plain 401 refusal. The package contract requires root, configured-index, and resolved-index requests to take the authenticated entry, so an alias the selector marked `anonymous` both skipped Connection's browser admission and exposed the shell to an unauthenticated request. The exposure is the authentication invariant, not the bytes; on Linux the same request is a 404, which is why the shipped tests never saw it.

## Decision

The entry is identified by the file the path resolves to. `isIndexEntry` keeps the exact comparisons as the fast path and, for every other candidate, compares `realpathSync.native` of the target against `realpathSync.native(distIndex)`. Both the fallback's `auth` selector and its resource use `isIndexEntry`, so a case-insensitive or symlink alias takes the authenticated entry and renders for the admitted Peer. A path that cannot be resolved is not the entry, and the caller's read reports the same 404 it would have reported anyway.

## Alternatives considered

- **Compare lowercased paths.** Rejected: it makes every case-distinct file on a case-sensitive filesystem an index request, so a deployment that really ships `INDEX.html` next to `index.html` would serve the shell instead of that file.
- **Detect the volume's case sensitivity once and compare case-insensitively only there.** Rejected: the detection is itself a filesystem probe with the same failure modes, and it still misses aliases that are not about case (a symlink to the index, an 8.3 short name on NTFS).
- **Reject any non-exact path whose lowercase form equals the index path.** Rejected as incomplete for the same reason, and it turns a legitimate asset into a 403 instead of serving it.
- **Leave it and document the alias.** Rejected: the fence is a security boundary the repository states twice, and the fix is two `realpath` calls on the paths that are not already the exact index.

## Consequences

- Any case-insensitive or symlink alias that resolves to the configured index takes the same authenticated entry as `/index.html`: an unauthenticated request gets WebServer's plain 401 refusal without a shell or boot fact; a Provider-admitted owner or device Peer gets the rendered index as its admitted Peer; non-index files remain public under the source fence.
- Every static request that is not the exact index pays two `realpath` syscalls; the exact paths keep the comparison-only fast path.
- A case-distinct file on a case-sensitive volume is unaffected: resolution fails or returns a different file, so it stays a static asset.

## Testing

- `packages/host/frontend-static/tests/frontend-static.spec.ts` probes the fixture volume for a case-insensitive index alias in the real Loader composition: on a case-insensitive volume, `/INDEX.html` and `/Index.HTML` each run the credential provider and receive a 401 refusal; on a case-sensitive volume, `/INDEX.html` returns 404 with no credential attempt. `/app.js` remains a public 200 in both branches.
- A second test uses the case alias when present and otherwise creates a symlink to `index.html`, proving the alias takes the authenticated entry: the unauthenticated request is 401, and a provider-admitted owner Peer renders the index with the test's index injection delivered to that Peer; the credential provider runs for both requests.
- The frontend-static package suite passes 11 tests; source `tsc-compat` and oxlint pass.
