// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { TestRemote, usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject, NS } from '../src/client/index.ts'
import { McpSettingsTab } from '../src/client/McpSettingsTab.tsx'
import type { McpSettingsTabInjected } from '../src/client/McpSettingsTab.tsx'
import { MCP_SERVERS_NS } from '../src/client/mcp-tab-controller.ts'
import * as hostPlugin from '../src/index.ts'

usePinnedBrowserLanguages('zh-CN')
afterEach(cleanup)

const EMPTY = { entries: [] }
type ListResult =
  | { readonly ok: true; readonly value: typeof EMPTY }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

async function bench() {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(hostPlugin).await()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  const remote = new TestRemote(ctx)
  const list = vi.fn<() => Promise<ListResult>>()
    .mockResolvedValue({ ok: true, value: EMPTY })
  const mcpServers = { list }
  Object.assign(remote, { mcpServers })
  ctx.provide('remote.mcpServers', mcpServers)
  const set = vi.fn<(field: string, value: unknown) => Promise<boolean>>().mockResolvedValue(true)
  const mutate = vi.fn<() => Promise<boolean>>().mockResolvedValue(true)
  const scope = {
    getSnapshot: () => ({
      status: 'ready' as const,
      value: { servers: { filesystem: { enabled: true, transport: 'stdio' as const } } },
      base: undefined,
      user: undefined,
      revision: 1,
      writable: true,
      mode: 'host' as const,
    }),
    subscribe: () => () => {},
    set,
    mutate,
    unset: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
  }
  const get = vi.fn(() => scope)
  ctx.provide('configForms', { get } as never)
  return { ctx, remote, slots: ctx.get('slots') as SlotRegistry, locale, list, get, set, mutate }
}

function declare(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: { 'settings.section': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

describe('ui-settings-mcp browser plugin', () => {
  it('declares only the services used by the roster contribution', () => {
    expect(inject).toEqual(['slots', 'locale', 'remote', 'remote.mcpServers', 'configForms'])
  })

  it('registers a localized section without reading the Remote eagerly', async () => {
    const b = await bench()
    declare(b.slots)
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()

    const entry = b.slots.entries('settings.section')[0]!
    expect(entry.component).toBe(McpSettingsTab)
    expect(entry.options).toMatchObject({ id: 'mcp', order: 35 })
    expect(entry.locale).toBe(NS)
    expect(resolveSlotLabel(entry.options.label)).toBe('MCP')
    expect(b.get).toHaveBeenCalledWith(MCP_SERVERS_NS)
    expect(b.list).not.toHaveBeenCalled()
    b.remote.emit('mcp-servers/change', [])
    b.ctx.emit('connection/reset')
    expect(b.list).not.toHaveBeenCalled()

    const injected = (entry.inject as unknown as () => McpSettingsTabInjected)()
    await injected.load()
    expect(injected.hooks.roster.getSnapshot()).toEqual({ status: 'ready', snapshot: EMPTY })
    expect(b.list).toHaveBeenCalledOnce()
    b.list.mockResolvedValueOnce({ ok: false, error: { code: 'REMOTE_ERROR', message: 'unavailable' } })
    await injected.load()
    expect(injected.hooks.roster.getSnapshot()).toEqual({ status: 'error' })

    b.remote.emit('mcp-servers/change', [])
    b.ctx.emit('connection/reset')
    await vi.waitFor(() => {
      expect(injected.hooks.roster.getSnapshot()).toEqual({ status: 'ready', snapshot: EMPTY })
    })
    expect(b.list).toHaveBeenCalledTimes(4)

    await injected.setEnabled('filesystem', false)
    expect(b.set).not.toHaveBeenCalled()
    expect(b.mutate).toHaveBeenCalledWith([{ op: 'set', path: ['servers', 'filesystem', 'enabled'], value: false }])
    await fiber.dispose()
    b.remote.emit('mcp-servers/change', [])
    b.ctx.emit('connection/reset')
    await injected.load()
    expect(b.list).toHaveBeenCalledTimes(4)
    await b.ctx.fiber.dispose()
  })

  it('follows locale and recovers across late declaration and declarer reload', async () => {
    const b = await bench()
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.slots.entries('settings.section')).toHaveLength(0)

    const stop = declare(b.slots)
    await vi.waitFor(() => { expect(b.slots.entries('settings.section')).toHaveLength(1) })
    b.locale.setLocale('en')
    expect(resolveSlotLabel(b.slots.entries('settings.section')[0]!.options.label)).toBe('MCP')

    stop()
    expect(b.slots.entries('settings.section')).toHaveLength(0)
    declare(b.slots)
    await vi.waitFor(() => {
      expect(b.slots.entries('settings.section')[0]?.component).toBe(McpSettingsTab)
    })

    await fiber.dispose()
    expect(b.slots.entries('settings.section')).toHaveLength(0)
    expect(() => b.locale.register(NS, 'zh', {})).not.toThrow()
    await b.ctx.fiber.dispose()
  })
})
