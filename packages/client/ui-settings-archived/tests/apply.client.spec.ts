/** Archived settings section registration: slot entry, locale label, and injected actions. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply, inject } from '@deepseek-ai/dsh-client-ui-settings-archived/client'
import { ArchivedSection } from '../src/client/ArchivedSection.tsx'
import * as host from '../src/index.ts'

function declare(slots: SlotRegistry): void {
  slots.register({
    name: 'root',
    children: { 'settings.section': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

async function bench(): Promise<{
  ctx: Context
  slots: SlotRegistry
  locale: LocaleRuntime
  sessions: {
    refresh: ReturnType<typeof vi.fn>
    deleteSession: ReturnType<typeof vi.fn>
    list: { getSnapshot(): { byId: Record<string, unknown> }; subscribe(listener: () => void): () => void }
  }
  workspaces: { unarchiveSession: ReturnType<typeof vi.fn> }
  uiWorkspace: { openSession: ReturnType<typeof vi.fn> }
}> {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  const sessions = {
    refresh: vi.fn(async () => {}),
    deleteSession: vi.fn(async (sessionId: SessionId) => ({
      ok: true as const, value: { deletedSessionIds: [sessionId] },
    })),
    list: {
      getSnapshot: () => ({ byId: {} }),
      subscribe: () => () => {},
    },
  }
  const workspaces = {
    unarchiveSession: vi.fn(async () => {}),
    list: {
      getSnapshot: () => ({ items: [], archivedSessionIds: [] }),
      subscribe: () => () => {},
    },
  }
  const uiWorkspace = { openSession: vi.fn() }
  ctx.provide('sessions', sessions as never)
  ctx.provide('workspaces', workspaces as never)
  ctx.provide('uiWorkspace', uiWorkspace as never)
  return {
    ctx,
    slots: ctx.get('slots') as SlotRegistry,
    locale,
    sessions,
    workspaces,
    uiWorkspace,
  }
}

describe('ui-settings-archived apply', () => {
  it('deletes through the injected Session action and reports a refused deletion', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const id = SessionId('archived')
    await expect(entryInjected(b).remove(id)).resolves.toBeUndefined()
    expect(b.sessions.deleteSession).toHaveBeenCalledExactlyOnceWith(id)
    b.sessions.deleteSession.mockResolvedValueOnce({
      ok: false, error: new RemoteError('gateway/bad-request', 'delete refused', {}),
    })
    await expect(entryInjected(b).remove(id)).rejects.toThrow('delete refused')
  })

  it('loads its host entry as a function plugin', async () => {
    const ctx = new Context()
    try {
      expect('default' in host).toBe(false)
      await ctx.plugin(host).await()
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('declares the services it uses', () => {
    expect(inject).toEqual(['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace'])
  })

  it('registers the archived nav entry with order 40 and locale copy', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = b.slots.entries('settings.section')[0]!
    expect(entry.component).toBe(ArchivedSection)
    expect(entry.options).toMatchObject({ id: 'archived', order: 40 })
    expect(resolveSlotLabel(entry.options.label)).toBe('已归档')
    b.locale.setLocale('en')
    expect(resolveSlotLabel(entry.options.label)).toBe('Archived')
  })

  it('restore unarchives, opens when the row is present, and stays put otherwise', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = b.slots.entries('settings.section')[0]!
    const injected = entry.inject as unknown as () => import('../src/client/ArchivedSection.tsx').ArchivedSectionInjected
    await expect(injected().restore('s1' as never)).resolves.toBe(false)
    expect(b.workspaces.unarchiveSession).toHaveBeenCalledWith('s1')
    expect(b.uiWorkspace.openSession).not.toHaveBeenCalled()

    b.sessions.list.getSnapshot = () => ({ byId: { s1: {} } })
    await expect(injected().restore('s1' as never)).resolves.toBe(true)
    expect(b.uiWorkspace.openSession).toHaveBeenCalledWith('s1')
  })

  it('refresh reloads the session list', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await entryInjected(b).refresh()
    expect(b.sessions.refresh).toHaveBeenCalledOnce()
  })
})

function entryInjected(b: Awaited<ReturnType<typeof bench>>) {
  const entry = b.slots.entries('settings.section')[0]!
  const factory = entry.inject as unknown as () => import('../src/client/ArchivedSection.tsx').ArchivedSectionInjected
  return factory()
}
