---
kind: upgrade-guide
description: "Base profiles no longer mount the MCP server manager; add the row explicitly where a host-global MCP roster is required."
---

# MCP server manager no longer mounts with base profiles

English | [中文](guide.zh.md)

## Change

`@deepseek-ai/dsh-base` no longer mounts `@deepseek-ai/dsh-mcp-manager`. Web and Desktop still mount it from `@deepseek-ai/dsh-web-app`, and the SDK profile mounts it from `@deepseek-ai/dsh-sdk-app`; those rows include the credentials dependency. Headless, ACP, and custom profiles composed only from base no longer have the host-global MCP manager by default: its server roster, manager server rows, plugin registrations, and management operations are unavailable until you add the row.

ACP clients can still attach MCP servers to one session through `mcpServers` in `session/new` or `session/resume`. That path mounts `dsh-mcp-client` instances directly and does not use the manager. Plain `dsh-mcp-client` rows and other existing composition rows continue to work.

## Migration

1. Web, Desktop, and SDK profiles need no change. Do not add another `mcp-manager` row to them.
2. To restore the host-global manager in a headless, ACP, or custom base-only profile, insert this row in the profile's `cordis.patch.yml` or a `--patch` overlay. Keep your existing `servers` map under `config` when you had configured one.

```yaml
- insert:
    - id: mcp-manager
      name: '@deepseek-ai/dsh-mcp-manager'
      inject: [credentials]
      config:
        servers: {}
```

3. If a profile patch previously only overrode the base `mcp-manager` row, convert it to the inserted row above; a standalone `- id: mcp-manager` override no longer has a base row to modify.
4. Start the profile and confirm the configured server's tools are available. For ACP, create a session with `mcpServers` and call one of its tools; the session-level path needs no manager row. A Loader warning naming the manager or a server row means the inserted row did not activate.
