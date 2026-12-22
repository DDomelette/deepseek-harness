/**
 * The phone-access layer over a real Loader tree: the row mounts the `mob`
 * Remote namespace, and its `joinUrl` reads the fence snapshot through the
 * injected services — declared authority, loopback-only bind, and a concrete
 * non-loopback listener.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import { apply } from '../src/index.ts'
import type { MobJoinController } from '../src/controller.ts'

const LAN_URL = 'http://192.168.1.5:4567/'

const contexts: Context[] = []
const tempRoots: string[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true })
  Reflect.deleteProperty(globalThis, '__dshMobApply')
  Reflect.deleteProperty(globalThis, '__dshMobWebStartup')
  Reflect.deleteProperty(globalThis, '__dshMobRoutes')
})

interface BenchFacts {
  /** The bind host the webServer fixture reports. */
  host: string
  /** The declared trusted hosts the webStartup fixture provides. */
  lanAddresses: string[]
}

/**
 * Boot a Loader tree of fixture rows plus the source-plane plugin.
 * @param facts - bind host and fence snapshot the fixtures report.
 * @returns the settled context holding the mounted `mob` namespace.
 */
async function bootTree(facts: BenchFacts): Promise<Context> {
  const root = mkdtempSync(join(tmpdir(), 'dsh-mob-composition-'))
  tempRoots.push(root)
  writeFileSync(join(root, 'webserver.mjs'), `
export const apply = ctx => ctx.provide('webServer', {
  host: ${JSON.stringify(facts.host)},
  port: 4567,
  protocol: 'http:',
  register(route) {
    globalThis.__dshMobRoutes.push(route.path)
    return () => { globalThis.__dshMobRoutes.splice(globalThis.__dshMobRoutes.indexOf(route.path), 1) }
  },
})
`)
  writeFileSync(join(root, 'runtime.mjs'), `
export const inject = ['webServer']
export const apply = ctx => ctx.provide('webStartup', globalThis.__dshMobWebStartup)
`)
  writeFileSync(join(root, 'connection.mjs'), `
export const inject = ['webServer']
export const apply = ctx => {
  const auth = { register: () => () => {} }
  const records = new Map()
  ctx.provide('connection.authentication', auth)
  ctx.provide('credentials', {
    async readRecord(key) { return records.get(String(key)) },
    async modifyRecord(key, mutate) {
      const next = await mutate(records.get(String(key)))
      if (next !== undefined) records.set(String(key), next)
      return records.get(String(key))
    },
  })
  ctx.provide('remoteAccess', { registerPolicy: () => () => {} })
  ctx.provide('deviceHub', { bind: () => () => {} })
  ctx.provide('connection', {
    authentication: auth,
    createPeer: () => ({ dispose: async () => {} }),
  })
}
`)
  // Node imports the fixture row outside Vite's source resolver, so delegate
  // to the source-plane plugin already imported by this test.
  writeFileSync(join(root, 'mob.mjs'), `
export const name = 'mob-join'
export const inject = ['webServer', 'connection']
export const apply = ctx => globalThis.__dshMobApply(ctx)
`)
  writeFileSync(join(root, 'cordis.yml'), [
    '- id: webserver',
    `  name: ${pathToFileURL(join(root, 'webserver.mjs')).href}`,
    '- id: web-runtime',
    `  name: ${pathToFileURL(join(root, 'runtime.mjs')).href}`,
    '- id: connection',
    `  name: ${pathToFileURL(join(root, 'connection.mjs')).href}`,
    '- id: mob-join',
    `  name: ${pathToFileURL(join(root, 'mob.mjs')).href}`,
    '',
  ].join('\n'))

  Reflect.set(globalThis, '__dshMobApply', apply)
  Reflect.set(globalThis, '__dshMobWebStartup', { trustedHosts: facts.lanAddresses })
  Reflect.set(globalThis, '__dshMobRoutes', [])

  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(join(root, 'cordis.yml')).href } })
  await ctx.loader.await()
  return ctx
}

/** The mounted namespace, or a failed expectation when the row did not activate. */
function joinController(ctx: Context): MobJoinController {
  const controller = ctx.get('mobJoin') as MobJoinController | undefined
  expect(controller).toBeDefined()
  return controller as MobJoinController
}

/** The classified failure of one joinUrl call. */
function failureOf(ctx: Context): unknown {
  try {
    joinController(ctx).joinUrl()
  } catch (error: unknown) {
    return error
  }
  throw new Error('joinUrl resolved where a failure was expected')
}

describe('mob join namespace over a Loader tree', () => {
  it('returns the token-free origin from the declared trusted host', async () => {
    const ctx = await bootTree({ host: '192.168.1.5', lanAddresses: ['192.168.1.5'] })
    expect(joinController(ctx).joinUrl()).toBe(LAN_URL)
  })

  it('classifies a deployment that declared no origin as mob/no-advertised-origin', async () => {
    const ctx = await bootTree({ host: '127.0.0.1', lanAddresses: [] })
    expect(remoteErrorOf(failureOf(ctx))).toMatchObject({ code: 'mob/no-advertised-origin', details: {} })
  })

  it('uses the concrete bind without requiring a duplicate trusted-host declaration', async () => {
    const ctx = await bootTree({ host: '192.168.1.5', lanAddresses: [] })
    expect(joinController(ctx).joinUrl()).toBe(LAN_URL)
  })

  it('registers every pairing route through the real Loader tree', async () => {
    await bootTree({ host: '127.0.0.1', lanAddresses: [] })
    const routes = Reflect.get(globalThis, '__dshMobRoutes')
    if (!Array.isArray(routes)) throw new Error('the fixture recorded no route list')
    expect([...routes].sort()).toEqual([
      '/pair', '/pair/approve', '/pair/bind', '/pair/devices', '/pair/devices/label', '/pair/devices/lifetime', '/pair/devices/purge',
      '/pair/devices/restore', '/pair/requests', '/pair/revoke', '/pair/session', '/pair/state',
    ])
  })
})
