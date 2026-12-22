---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-11-09-fork-message-attribution

[English](2026-11-09-fork-message-attribution.md) | 中文

## 概述

将 notes、tool-cordis 和 fixture 消息来源标记登记为生产方拥有的归属信息。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

新增标记描述消息来自哪里。现有来源种类和消息字段保留原有含义。未加载这些生产方的读取器会保留种类和 JSON 元数据，并派生相同的消息内容。Session 格式及已提交的旧世代保持完整。

<a id="verification"></a>
## 验证

运行原生来源接纳测试。44 项测试通过，覆盖未压缩和 Zstandard 的读写句柄，并验证没有生产方时仍能保留来源及磁盘字节。

<a id="dev-note"></a>
## 开发备注

无。
