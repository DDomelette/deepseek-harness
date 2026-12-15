import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { SESSION_FORMAT_VERSION, SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { createLiveSession, MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { SessionHeader } from '@deepseek-ai/dsh-session'
import { SessionPersistenceDeletionUnsupportedError, SessionPersistenceNotFoundError } from '@deepseek-ai/dsh-session-persistence'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import SessionDeletionService from '@deepseek-ai/dsh-session-deletion'

const roots: Context[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map(ctx => ctx.fiber.dispose()))
})

function header(id: string, parent?: string): SessionHeader {
  return {
    version: SESSION_FORMAT_VERSION,
    isSeeded: false,
    id: SessionId(id),
    createdAt: 1000,
    cwd: '/work',
    ...parent === undefined ? {} : { parentSession: SessionId(parent) },
  }
}

interface HarnessOptions {
  pool?: MemoryMediaPool
  headers?: SessionHeader[]
  live?: string[]
  persistenceDelete?: (id: SessionId) => Promise<void>
  forgetSession?: (id: SessionId) => Promise<void>
  workspaceRegistry?: false
}

/**
 * Stand-in Workspace registry recording the one verb deletion reaches for
 * cleanup: `forgetSession`, whose durable effects the registry's own suite
 * covers.
 * @param onForget - hook standing in for a failing registry write.
 * @returns the provider value and the ids it was asked to forget.
 */
function workspaceRegistry(onForget?: (id: SessionId) => Promise<void>) {
  const forgotten: SessionId[] = []
  const forgetSession = vi.fn(async (id: SessionId) => {
    forgotten.push(id)
    await onForget?.(id)
  })
  return { stub: { forgetSession }, forgotten }
}

async function harness(options: HarnessOptions = {}) {
  const ctx = new Context()
  roots.push(ctx)
  const pool = options.pool ?? new MemoryMediaPool()
  await ctx.plugin(Storage)
  ctx.storage.backend.register('memory', new MemoryStorageBackend(pool))
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.storage.mount('domain', facility)
  ctx.provide('storageDomain', facility)

  const headers = options.headers ?? []
  const stored = new Map(headers.map(meta => [meta.id, meta]))
  const deleted: string[] = []
  ctx.provide('sessions', {
    list: () => (options.live ?? []).map(id => ({ header: header(id) })),
    get: (id: SessionId) => (options.live ?? []).includes(id) ? ({ id }) : undefined,
  } as never)
  ctx.provide('sessionPersistence', {
    list: async () => [...stored.values()].map(header => ({ header, asOfSeq: 0 })),
    delete: options.persistenceDelete ?? (async (id: SessionId) => {
      if (!stored.delete(id)) throw new SessionPersistenceNotFoundError(id)
      deleted.push(id)
    }),
  } as never)
  const { stub, ...cleanupCalls } = workspaceRegistry(options.forgetSession)
  if (options.workspaceRegistry !== false) ctx.provide('workspaceRegistry', stub as never)
  const fiber = await ctx.plugin(SessionDeletionService)
  return { ctx, pool, deleted, ...cleanupCalls, stored, fiber }
}

describe('SessionDeletionService', () => {
  it('refuses deletion before its storage domain is open', async () => {
    const ctx = new Context()
    roots.push(ctx)
    const deletion = new SessionDeletionService(ctx)
    await expect(deletion.delete({ sessionId: SessionId('root'), recursive: true })).rejects.toThrow('not started yet')
  })

  it('rejects cyclic persisted lineage before deleting any member', async () => {
    const { ctx, deleted } = await harness({ headers: [header('root', 'child'), header('child', 'root')] })
    await expect(ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true })).rejects.toThrow('lineage contains a cycle')
    expect(deleted).toEqual([])
  })

  it('detaches the complete plan and permits cleanup without Workspace registration', async () => {
    const live = ['root']
    const { ctx, deleted, pool } = await harness({ headers: [header('root')], live, workspaceRegistry: false })
    const detach = vi.fn(async () => { live.splice(0) })
    await ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true }, detach)
    expect(detach).toHaveBeenCalledWith(['root'])
    expect(deleted).toEqual(['root'])
    expect(pool.media.get('session_deletion')?.tables.get('plans')?.size).toBe(0)
  })

  it('recognizes a duplicate persistence error class but preserves unrelated failures', async () => {
    const gone = Object.assign(new Error('already gone'), { name: 'SessionPersistenceNotFoundError' })
    const remove = vi.fn<(id: SessionId) => Promise<void>>().mockRejectedValueOnce('backend unavailable').mockRejectedValueOnce(gone)
    const { ctx, forgotten } = await harness({ headers: [header('root')], persistenceDelete: remove })
    const request = { sessionId: SessionId('root'), recursive: true }
    await expect(ctx.sessionDeletion.delete(request)).rejects.toBe('backend unavailable')
    await expect(ctx.sessionDeletion.delete(request)).resolves.toEqual({ deletedSessionIds: ['root'] })
    expect(forgotten).toEqual(['root'])
  })

  it('serializes repeated roots and refuses overlapping descendant plans', async () => {
    let release!: () => void
    let entered!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const started = new Promise<void>((resolve) => { entered = resolve })
    const { ctx, stored } = await harness({
      headers: [header('root'), header('child', 'root')],
      persistenceDelete: async (id) => { entered(); await gate; stored.delete(id) },
    })
    const request = { sessionId: SessionId('root'), recursive: true }
    const first = ctx.sessionDeletion.delete(request)
    await started
    const repeat = expect(ctx.sessionDeletion.delete(request)).rejects.toMatchObject({ code: 'session-not-found' })
    try {
      await expect(ctx.sessionDeletion.delete({ sessionId: SessionId('child'), recursive: true }))
        .rejects.toMatchObject({ code: 'session-running', runningSessionIds: ['child'] })
    } finally {
      release()
    }
    await first
    await repeat
  })

  it('keeps completed Workspace cleanup when a later persistence delete needs retry', async () => {
    let fail = true
    const { ctx, stored, forgotten } = await harness({
      headers: [header('root'), header('child', 'root')],
      persistenceDelete: async (id) => {
        if (id === SessionId('root') && fail) { fail = false; throw new Error('storage unavailable') }
        stored.delete(id)
      },
    })
    const request = { sessionId: SessionId('root'), recursive: true }
    await expect(ctx.sessionDeletion.delete(request)).rejects.toThrow('storage unavailable')
    await ctx.sessionDeletion.delete(request)
    expect(forgotten).toEqual(['child', 'root'])
  })

  it('deletes leaves before roots and reports the bottom-up order', async () => {
    const { ctx, deleted } = await harness({
      headers: [header('root'), header('child', 'root'), header('leaf', 'child')],
    })
    const result = await ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true })
    expect(result.deletedSessionIds).toEqual(['leaf', 'child', 'root'])
    expect(deleted).toEqual(['leaf', 'child', 'root'])
  })

  it('refuses any attached cascade member with zero deletion', async () => {
    const { ctx, deleted } = await harness({
      headers: [header('root'), header('child', 'root')],
      live: ['child'],
    })
    await expect(ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true }))
      .rejects.toMatchObject({ code: 'session-running', runningSessionIds: ['child'] })
    expect(deleted).toEqual([])
  })

  it('refuses a non-recursive delete when descendants exist', async () => {
    const { ctx, deleted } = await harness({ headers: [header('root'), header('child', 'root')] })
    await expect(ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: false }))
      .rejects.toMatchObject({ code: 'session-has-descendants' })
    expect(deleted).toEqual([])
  })

  it('maps an unknown target to session-not-found', async () => {
    const { ctx } = await harness()
    await expect(ctx.sessionDeletion.delete({ sessionId: SessionId('ghost'), recursive: true }))
      .rejects.toMatchObject({ code: 'session-not-found' })
  })

  it('reports a persistence backend that cannot permanently delete', async () => {
    const { ctx, forgotten } = await harness({
      headers: [header('root')],
      persistenceDelete: async () => {
        throw new SessionPersistenceDeletionUnsupportedError('SQLite')
      },
    })
    await expect(ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true }))
      .rejects.toMatchObject({
        name: 'SessionDeletionError',
        code: 'session-deletion-unsupported',
        message: expect.stringContaining('SQLite Session persistence does not support permanent deletion'),
      })
    expect(forgotten).toEqual([])
  })

  it('forgets members that are already gone by execution time, then clears the plan', async () => {
    const { ctx, deleted, forgotten, pool } = await harness({
      headers: [header('root'), header('child', 'root')],
      persistenceDelete: async (id) => {
        if (id === SessionId('child')) throw new SessionPersistenceNotFoundError(id)
        deleted.push(id)
      },
    })
    const result = await ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true })
    expect(result.deletedSessionIds).toEqual(['child', 'root'])
    expect(forgotten).toEqual(['child', 'root'])
    const planMedium = pool.media.get('session_deletion')
    expect(planMedium?.tables.get('plans')?.size).toBe(0)
  })

  it('retries workspace cleanup from the durable plan after a mid-cascade failure', async () => {
    const pool = new MemoryMediaPool()
    let leafForgetAttempts = 0
    const first = await harness({
      pool,
      headers: [header('root'), header('child', 'root'), header('leaf', 'child')],
      forgetSession: async (id) => {
        if (id === SessionId('leaf') && leafForgetAttempts++ === 0) {
          throw new Error('workspace write down')
        }
      },
    })
    await expect(first.ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true }))
      .rejects.toThrow(/workspace write down/)
    // Leaf persistence is done and durably marked; root/child remain pending.
    const planMedium = first.pool.media.get('session_deletion')
    const plan = planMedium?.tables.get('plans')?.get('root') as { members: Array<{ sessionId: string; persistence: string }> } | undefined
    expect(plan).toBeDefined()
    expect(plan?.members.find(member => member.sessionId === 'leaf')?.persistence).toBe('done')

    await first.fiber.dispose()
    const second = await harness({
      pool,
      headers: [header('root'), header('child', 'root')],
    })
    const result = await second.ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true })
    // The reported set keeps the plan's member order, while cleanup runs in the
    // re-derived leaves-first order: the retry's lineage holds only root and
    // child, so the member no longer persisted is cleaned after both.
    expect(result.deletedSessionIds).toEqual(['leaf', 'child', 'root'])
    expect(second.deleted).toEqual(['child', 'root'])
    expect(second.forgotten).toEqual(['child', 'root', 'leaf'])
    expect(second.pool.media.get('session_deletion')?.tables.get('plans')?.size).toBe(0)
  })

  it('rolls back a session/created while its id is in an active deletion plan', async () => {
    const ctx = new Context()
    roots.push(ctx)
    const pool = new MemoryMediaPool()
    await ctx.plugin(Storage)
    ctx.storage.backend.register('memory', new MemoryStorageBackend(pool))
    const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
    ctx.storage.mount('domain', facility)
    ctx.provide('storageDomain', facility)
    await ctx.plugin(SessionStore)
    await ctx.plugin(MemorySessionDataService)

    let releaseDelete: (() => void) | undefined
    const deleteGate = new Promise<void>((resolve) => { releaseDelete = resolve })
    let deleteStarted: (() => void) | undefined
    const started = new Promise<void>((resolve) => { deleteStarted = resolve })
    ctx.provide('sessionPersistence', {
      list: async () => [{ header: header('root'), asOfSeq: 0 }],
      delete: async (_id: SessionId) => {
        deleteStarted?.()
        await deleteGate
      },
    } as never)
    ctx.provide('workspaceRegistry', workspaceRegistry().stub as never)
    await ctx.plugin(SessionDeletionService)

    const pending = ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true })
    await started
    try {
      await expect(createLiveSession(ctx, { id: SessionId('root') })).rejects.toThrow(/while it is being deleted/)
      await expect(createLiveSession(ctx, {
        id: SessionId('new-child'), meta: { parentSession: SessionId('root') },
      })).rejects.toThrow(/while it is being deleted/)
      await createLiveSession(ctx, { id: SessionId('unrelated') })
      await createLiveSession(ctx, { id: SessionId('unrelated-child'), meta: { parentSession: SessionId('unrelated') } })
    } finally {
      releaseDelete?.()
    }
    await expect(pending).resolves.toEqual({ deletedSessionIds: ['root'] })
  })

  it('deletes a member discovered on retry before its own ancestor', async () => {
    const ctx = new Context()
    roots.push(ctx)
    const pool = new MemoryMediaPool()
    await ctx.plugin(Storage)
    ctx.storage.backend.register('memory', new MemoryStorageBackend(pool))
    const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
    ctx.storage.mount('domain', facility)
    ctx.provide('storageDomain', facility)

    const stored = new Map<string, SessionHeader>([
      ['root', header('root')],
      ['child', header('child', 'root')],
    ])
    const deleted: string[] = []
    let failChild = true
    ctx.provide('sessions', { list: () => [], get: () => undefined } as never)
    ctx.provide('sessionPersistence', {
      list: async () => [...stored.values()].map(header => ({ header, asOfSeq: 0 })),
      delete: async (id: SessionId) => {
        if (id === SessionId('child') && failChild) {
          failChild = false
          throw new Error('storage unavailable')
        }
        stored.delete(id)
        deleted.push(id)
      },
    } as never)
    ctx.provide('workspaceRegistry', workspaceRegistry().stub as never)
    await ctx.plugin(SessionDeletionService)

    await expect(ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true }))
      .rejects.toThrow('storage unavailable')
    // The retry discovers a descendant of a member the first attempt left pending.
    stored.set('grand', header('grand', 'child'))

    const result = await ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true })
    expect(deleted).toEqual(['grand', 'child', 'root'])
    expect(result.deletedSessionIds).toEqual(['child', 'root', 'grand'])
  })

  it('refuses a child created while the deletion is still enumerating lineage', async () => {
    const ctx = new Context()
    roots.push(ctx)
    const pool = new MemoryMediaPool()
    await ctx.plugin(Storage)
    ctx.storage.backend.register('memory', new MemoryStorageBackend(pool))
    const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
    ctx.storage.mount('domain', facility)
    ctx.provide('storageDomain', facility)
    await ctx.plugin(SessionStore)
    await ctx.plugin(MemorySessionDataService)

    let releaseList: (() => void) | undefined
    const listGate = new Promise<void>((resolve) => { releaseList = resolve })
    let listStarted: (() => void) | undefined
    const started = new Promise<void>((resolve) => { listStarted = resolve })
    ctx.provide('sessionPersistence', {
      list: async () => {
        listStarted?.()
        await listGate
        return [{ header: header('root'), asOfSeq: 0 }]
      },
      delete: async (_id: SessionId) => {},
    } as never)
    ctx.provide('workspaceRegistry', workspaceRegistry().stub as never)
    await ctx.plugin(SessionDeletionService)

    const pending = ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true })
    await started
    try {
      await expect(createLiveSession(ctx, {
        id: SessionId('child'), meta: { parentSession: SessionId('root') },
      })).rejects.toThrow(/while it is being deleted/)
    } finally {
      releaseList?.()
    }
    await expect(pending).resolves.toEqual({ deletedSessionIds: ['root'] })
  })

  it('plans a descendant discovered after the first enumeration', async () => {
    const ctx = new Context()
    roots.push(ctx)
    const pool = new MemoryMediaPool()
    await ctx.plugin(Storage)
    ctx.storage.backend.register('memory', new MemoryStorageBackend(pool))
    const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
    ctx.storage.mount('domain', facility)
    ctx.provide('storageDomain', facility)

    const stored = new Map<string, SessionHeader>([
      ['root', header('root')],
      ['child', header('child', 'root')],
    ])
    let listCalls = 0
    ctx.provide('sessions', { list: () => [], get: () => undefined } as never)
    ctx.provide('sessionPersistence', {
      list: async () => {
        listCalls += 1
        const snapshot = [...stored.values()].map(header => ({ header, asOfSeq: 0 }))
        // A cold fork of a descendant commits its record after this pass has
        // already returned, so only a later pass can see it.
        if (listCalls === 1) queueMicrotask(() => { stored.set('grand', header('grand', 'child')) })
        return snapshot
      },
      delete: async (id: SessionId) => { stored.delete(id) },
    } as never)
    ctx.provide('workspaceRegistry', workspaceRegistry().stub as never)
    await ctx.plugin(SessionDeletionService)

    const result = await ctx.sessionDeletion.delete({ sessionId: SessionId('root'), recursive: true })
    expect(result.deletedSessionIds).toContain('grand')
    expect(result.deletedSessionIds).toHaveLength(3)
    expect(stored.has('grand')).toBe(false)
  })
})
