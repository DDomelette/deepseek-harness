---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-09-fork-message-attribution

English | [中文](2026-11-09-fork-message-attribution.zh.md)

## Summary

Records the notes, tool-cordis, and fixture message-source labels as producer-owned attribution.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-09-fork-message-attribution
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-25-latest-reminder-source"
    after: "e827ad35962b804ae8fee7afeb067ccca0cd10c634c8b60e0e07444f7b119e99"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "2d3d56e64f5e8bec17a462cfe240f8db2a687797492fe47bc4647dcd895fb0ad"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-25-latest-reminder-source"
    after: "79f1f8162585e454212e9e0d13d6d0b1797f9d454b55b760607e5118cf6e5e2e"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "3b18fd5083acc3e25dc24fc5c96d8d33a98d28823742ccfd242f3c6f03f16064"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

The additions identify where a message came from. Existing source kinds and message fields retain their meaning. Readers without these producers preserve the kind and JSON metadata and derive the same message content. The Session format and prior committed generations stay intact.

<a id="verification"></a>
## Verification

Ran the native source admission suite. All 44 tests passed across uncompressed and Zstandard read and write handles, including preservation without the producer and unchanged on-disk bytes.

<a id="dev-note"></a>
## Dev Note

None.
