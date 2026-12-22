/** Skills settings section registration: slot injection, locale-following label, and disposal. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject } from '@deepseek-ai/dsh-client-ui-settings-skills/client'
import { SkillsSection } from '../src/client/SkillsSection.tsx'
import * as hostPlugin from '../src/index.ts'

async function bench(settings: object = {}, skills: object = {}): Promise<{
  ctx: Context
  slots: SlotRegistry
  remote: TestRemote
  locale: LocaleRuntime
  sessionsListeners: Set<() => void>
  setCurrentSession: (id: string | undefined) => void
}> {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(hostPlugin).await()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  const remote = new TestRemote(ctx, { skills, settings })
  ctx.provide('connection', { api: {}, isLoopback: true } as never)
  const sessionsListeners = new Set<() => void>()
  let currentSession: string | undefined
  ctx.provide('sessions', {
    list: {
      // The panel addresses its catalog with the session the main view retains.
      getSnapshot: () => ({
        byId: {
          background: { id: 'background', retainedBy: {} },
          ...currentSession === undefined ? {} : { [currentSession]: { id: currentSession, retainedBy: { mainView: 1 } } },
        },
      }),
      subscribe: (listener: () => void) => {
        sessionsListeners.add(listener)
        return () => { sessionsListeners.delete(listener) }
      },
    },
  } as never)
  return {
    ctx,
    remote,
    slots: ctx.get('slots') as SlotRegistry,
    locale,
    sessionsListeners,
    setCurrentSession: (id) => { currentSession = id },
  }
}

function declare(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: { 'settings.section': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

describe('ui-settings-skills apply', () => {
  it('addresses the main view Session rather than an earlier background row', async () => {
    const catalog = vi.fn(async () => ({ ok: true as const, value: { skills: [] } }))
    const describe = vi.fn(async () => ({
      ok: true as const, value: { writable: true, hasDocument: true, namespaces: [] },
    }))
    const b = await bench({ describe }, { catalog })
    b.setCurrentSession('visible-session')
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = b.slots.entries('settings.section')[0]!
    const face = (entry.inject as unknown as () => import('../src/client/SkillsSection.tsx').SkillsSectionInjected)()
    await face.load()
    expect(catalog).toHaveBeenCalledExactlyOnceWith({ sessionId: 'visible-session' })
    expect(face.hooks.skills.getSnapshot()).toMatchObject({ status: 'ready', noSession: false })
  })

  it('declares the services it uses', () => {
    expect(inject).toEqual(['slots', 'locale', 'sessions', 'remote', 'remote.skills', 'remote.settings'])
  })

  it('registers the skills nav entry for declarations before or after apply', async () => {
    const before = await bench()
    declare(before.slots)
    await before.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = before.slots.entries('settings.section')[0]!
    expect(entry.component).toBe(SkillsSection)
    expect(entry.options).toMatchObject({ id: 'skills', order: 30 })
    expect(resolveSlotLabel(entry.options.label)).toBe('技能')
    const injected = entry.inject as unknown as () => import('../src/client/SkillsSection.tsx').SkillsSectionInjected
    expect(typeof injected().load).toBe('function')
    expect(typeof injected().setEnabled).toBe('function')
    expect(injected().hooks.skills.getSnapshot().status).toBe('idle')

    const after = await bench()
    await after.ctx.plugin({ inject: [...inject], apply }).await()
    expect(after.slots.entries('settings.section')).toHaveLength(0)
    declare(after.slots)
    await Promise.resolve()
    expect(after.slots.entries('settings.section')[0]!.component).toBe(SkillsSection)
    expect(after.slots.entries('settings.section')).toHaveLength(1)
  })

  it('the label thunk follows the active locale without re-registration', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.locale.setLocale('en')
    expect(resolveSlotLabel(b.slots.entries('settings.section')[0]!.options.label)).toBe('Skills')
    b.locale.setLocale('zh')
    expect(resolveSlotLabel(b.slots.entries('settings.section')[0]!.options.label)).toBe('技能')
  })

  it('registers the zh/en nav dictionaries and disposes everything with the fiber', async () => {
    const b = await bench()
    declare(b.slots)
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.locale.bind('settings.skills')('nav')).toBe('技能')
    await fiber.dispose()
    expect(b.slots.entries('settings.section')).toHaveLength(0)
    expect(() => b.locale.register('settings.skills', 'zh', {})).not.toThrow()
    expect(() => b.locale.register('settings.skills', 'en', {})).not.toThrow()
  })

  it('ignores pushed invalidations before the page ever loaded', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.remote.emit('skills/change', [])
    b.ctx.emit('connection/reset')
  })

  it('routes skill toggles through the registered section into revision-guarded settings', async () => {
    const describe = vi.fn(async () => ({
      ok: true as const,
      value: { writable: true, hasDocument: true, namespaces: [{ ns: 'skill-settings', value: { disabled: [] }, revision: 4 }] },
    }))
    const update = vi.fn(async () => ({ ok: true as const, value: undefined }))
    const b = await bench({ describe, update })
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = b.slots.entries('settings.section')[0]!
    const face = (entry.inject as unknown as () => import('../src/client/SkillsSection.tsx').SkillsSectionInjected)()

    await face.load()
    await face.setEnabled('bundled-tool', false)

    expect(update).toHaveBeenCalledWith('skill-settings', { disabled: ['bundled-tool'] }, 4)
    expect(describe).toHaveBeenCalledTimes(2)
    expect(face.hooks.skills.getSnapshot()).toMatchObject({ status: 'ready', writing: [] })
  })

  it('refreshes a loaded page on catalog, connection, and active composition changes only', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = b.slots.entries('settings.section')[0]!
    const injected = entry.inject as unknown as () => import('../src/client/SkillsSection.tsx').SkillsSectionInjected
    const { hooks, load } = injected()
    // The first load reaches the session-id thunk before the intentionally
    // incomplete bench API fails; a ready snapshot then opens refreshes.
    await load().catch(() => undefined)
    hooks.skills.update((state) => { state.status = 'ready' })
    const subscribe = vi.spyOn(hooks.skills, 'getSnapshot')

    b.remote.emit('skills/change', [])
    expect(subscribe).toHaveBeenCalledTimes(1)
    b.ctx.emit('connection/reset')
    expect(subscribe).toHaveBeenCalledTimes(2)
    for (const listener of b.sessionsListeners) listener()
    expect(subscribe).toHaveBeenCalledTimes(2)
    b.setCurrentSession('sk-apply-next')
    for (const listener of b.sessionsListeners) listener()
    expect(subscribe).toHaveBeenCalledTimes(3)
    b.remote.emit('agent-preset/selected', ['sk-other', 'standard'])
    expect(subscribe).toHaveBeenCalledTimes(3)
    b.remote.emit('agent-preset/selected', ['sk-apply-next', 'standard'])
    expect(subscribe).toHaveBeenCalledTimes(4)
  })
})
