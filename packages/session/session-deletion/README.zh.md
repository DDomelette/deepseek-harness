---
description: "本包的配置与行为。"
kind: "package-reference"
---

# @deepseek-ai/dsh-session-deletion

[English](README.md) | 中文

## 概述

DeepSeek Harness 的递归会话删除编排插件。



可选的 detach 回调在持久化清理前收到已保留的完整计划。API 调用方用它释放自己持有的空闲句柄。自身 ID 或父会话属于活动计划的新会话会被拒绝。显式删除移除所有 JSONL 代际；普通迁移保留历史代际。

## 目录

- [服务](#service)
- [行为](#behavior)
- [错误](#errors)
- [模型体验](#model-experience)
- [已知限制与暂缓事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="service"></a>
## 服务

`ctx.sessionDeletion.delete({ sessionId, recursive })` 永久删除一个会话；当 `recursive` 为 true 时，同时删除其后代子代理会话。

该服务依赖 `storageDomain`，为每个 root id 保存一条 `session_deletion` 计划。

Web bundle 挂载这一行，[Session Controller](../../api/session-controller/README.zh.md) 才能回答 `session.delete`，[已归档设置页](../../client/ui-settings-archived/README.zh.md)在用户确认后调用它。两者都不挂载的 profile 就没有删除入口：Remote 方法会返回 `session/deletion-unavailable`。

<a id="behavior"></a>
## 行为

- 在第一次破坏性写入前，完整删除计划已持久化。
- 重试读取计划，而不是从剩余日志重新推导 lineage。
- 目标在 lineage 枚举开始前就被预留，且计划会被反复推导直到不再增长，因此在计划构建期间创建的 subagent 会进入计划，而不会在其父会话被删除后继续存在。
- 级联成员已附加时，以 `session-running` 拒绝整个删除。
- 存在后代且未允许递归时，以 `session-has-descendants` 拒绝。
- 删除顺序为叶子优先，崩溃后不会留下悬空的父会话。
- 每次尝试都会从当前 lineage 重新推导清理顺序，因此重试时发现的成员仍会先于其祖先被删除；不再持久存在的成员最后清理，而计划中的成员顺序仍是报告的删除集合。
- 已消失的成员标记为 `missing`，并且仍会执行 workspace 清理。
- 每个成员状态迁移都会在下一步操作前持久化。
- 同步 `session/created` 监听器会回滚活动计划成员或其新子会话的创建；不相关的会话仍可正常使用。

<a id="errors"></a>
## 错误

| 错误 | 含义 |
| --- | --- |
| `session-not-found` | 目标既不是 live 会话也未持久化，并且没有计划。 |
| `session-running` | 目标或后代已附加，或在删除期间被附加；details 携带 `runningSessionIds`。 |
| `session-has-descendants` | 未允许递归删除。 |
| `session-deletion-unsupported` | 所挂载的持久化后端无法永久删除会话；不会开始删除计划。 |

<a id="model-experience"></a>
## 模型体验

### 请求上下文与条件

#### What the model sees

本包没有模型可见界面。`ctx.sessionDeletion` 服务不注册工具、不注入提示词，也不写入会话事件。

#### Token 效果

零直接 token。

#### KV Cache 效果

与实时请求无关。

## 已知限制与暂缓事项

<a id="known-limitations-and-deferred-work"></a>

- 该服务不会取消运行中的会话；调用方需先取消。
- 仅当未挂载 `workspaceRegistry` 时才跳过 workspace 清理。
- 所挂载的持久化后端必须支持永久删除。SQLite 后端会以 `session-deletion-unsupported` 拒绝该操作；JSONL 是支持删除的后端。

<a id="dev-note"></a>
### 开发备注

无。

不发布运行时不变量伴随插件。本包在注册或写入处验证输入，不暴露可与独立事件流比对的第二份权威状态。
