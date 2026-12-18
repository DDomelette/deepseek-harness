---
kind: upgrade-guide
description: "base profile 不再挂载 MCP 服务器管理器；需要主机级 MCP 名单时请显式添加该行。"
---

# MCP 服务器管理器不再随 base profile 挂载

[English](guide.md) | 中文

## 变更

`@deepseek-ai/dsh-base` 不再挂载 `@deepseek-ai/dsh-mcp-manager`。Web 与 Desktop 仍通过 `@deepseek-ai/dsh-web-app` 挂载它，SDK profile 通过 `@deepseek-ai/dsh-sdk-app` 挂载它；这些行包含凭据依赖。只由 base 组成的 headless、ACP 和自定义 profile 默认不再有主机级 MCP 管理器：在添加该行之前，服务器名单、管理器服务器行、插件注册和管理操作都不可用。

ACP 客户端仍可在 `session/new` 或 `session/resume` 中通过 `mcpServers` 为单个会话挂载 MCP 服务器。该路径直接挂载 `dsh-mcp-client` 实例，不使用管理器。普通 `dsh-mcp-client` 行和其他既有组合行继续工作。

## 迁移

1. Web、Desktop 与 SDK profile 无需改动，不要再向它们添加 `mcp-manager` 行。
2. 要在 headless、ACP 或自定义 base-only profile 中恢复主机级管理器，请在 profile 的 `cordis.patch.yml` 或 `--patch` overlay 中插入以下行。之前配置过 `servers` 时，把原映射保留在 `config` 下。

```yaml
- insert:
    - id: mcp-manager
      name: '@deepseek-ai/dsh-mcp-manager'
      inject: [credentials]
      config:
        servers: {}
```

3. 如果 profile patch 过去只是覆盖 base 中的 `mcp-manager` 行，请改成上面插入行；单独的 `- id: mcp-manager` 覆盖已经没有可修改的 base 行。
4. 启动该 profile，确认所配置服务器的工具可用。对 ACP，创建一个带 `mcpServers` 的会话并调用其中一个工具；会话级路径不需要管理器行。如果 Loader 警告点名管理器或某个服务器行，说明插入的行没有激活。
