/** Mobile device service: provider admission, Hub binding, policy registration, and revocation. */

import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import type { ConnectionTrustRequest } from '@deepseek-ai/dsh-client-connection'
import DeviceHub from '@deepseek-ai/dsh-device-hub'
import type { DeviceId } from '@deepseek-ai/dsh-device-hub/types'
import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import { afterEach, describe, expect, it } from 'vitest'
import { MobileDevices } from '../src/mobile-devices.ts'
import type {} from '../src/device-types.ts'
import { RecordCredentials } from './browser-credentials.ts'

const SESSION = brandString<SessionId>('mobile-session')
const WORKSPACE = brandString<WorkspaceId>('mobile-workspace')

const roots: Context[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(ctx => ctx.fiber.dispose()))
})

function request(cookie?: string): ConnectionTrustRequest {
  return {
    headers: {
      host: '127.0.0.1:3080',
      ...cookie === undefined ? {} : { cookie },
    },
  }
}

function cookiePair(setCookie: string): string {
  return setCookie.split(';', 1)[0]!
}

async function harness(): Promise<{
  readonly ctx: Context
  readonly store: RecordCredentials
  readonly devices: Context['mobileDevices']
}> {
  const ctx = new Context()
  roots.push(ctx)
  const store = new RecordCredentials()
  ctx.provide('credentials', store)
  ctx.provide('workspaceRegistry', {
    list: () => [{ id: WORKSPACE, sessionIds: [SESSION] }],
  } as never)
  await ctx.plugin(Connection).await()
  await ctx.plugin(TypertRegistry).await()
  await ctx.plugin(RemoteAccessService).await()
  await ctx.plugin(DeviceHub, { maxDevices: 4, pollIntervalMs: 500 }).await()
  await ctx.plugin(MobileDevices, { deviceLifetimeDays: 30 }).await()
  return { ctx, store, devices: ctx.mobileDevices }
}

describe('MobileDevices', () => {
  it('registers a phone, binds it to Device Hub, and admits only the non-owner mobile principal', async () => {
    const { ctx, devices } = await harness()
    const device = await devices.register({ label: 'HUAWEI JAD-AL50' })
    const cookie = cookiePair(devices.issueCookie(request(), device.id) ?? '')

    const admission = ctx.connection.authentication.authenticate(request(cookie))
    expect('peer' in admission).toBe(true)
    if (!('peer' in admission)) return
    expect(admission.peer.principal).toEqual({ kind: 'mobile-device', deviceId: device.id })
    expect(admission.peer.interactions).toBe('answer')
    expect(ctx.connection.authentication.authenticate(request(cookie))).toMatchObject({ peer: admission.peer })
    expect(ctx.deviceHub.get(brandString<DeviceId>(device.id))).toMatchObject({
      id: brandString<DeviceId>(device.id),
      kind: 'phone',
    })

    expect(ctx.remoteAccess.decide({
      principal: admission.peer.principal,
      action: 'session/prompt',
      resources: [{ kind: 'session', id: SESSION }],
    })).toEqual({ kind: 'allow' })
    expect(ctx.remoteAccess.decide({
      principal: admission.peer.principal,
      action: 'settings/update',
      resources: [{ kind: 'global' }],
    }).kind).toBe('deny')
  })

  it('revokes immediately, closes the peer, and restores the same cookie', async () => {
    const { ctx, devices } = await harness()
    const device = await devices.register({ label: 'phone' })
    const setCookie = devices.issueCookie(request(), device.id)
    expect(setCookie).toBeDefined()
    const cookie = cookiePair(setCookie ?? '')
    const admitted = ctx.connection.authentication.authenticate(request(cookie))
    expect('peer' in admitted).toBe(true)
    if (!('peer' in admitted)) return
    const peer = admitted.peer

    expect(await devices.revoke(device.id)).toBe(true)
    expect(peer.signal.aborted).toBe(true)
    expect(ctx.connection.authentication.authenticate(request(cookie))).toEqual({ rejection: 401 })

    expect(await devices.restore(device.id)).toBe(true)
    const restored = ctx.connection.authentication.authenticate(request(cookie))
    expect('peer' in restored).toBe(true)
    if ('peer' in restored) expect(restored.peer.id).not.toBe(peer.id)
  })
})
