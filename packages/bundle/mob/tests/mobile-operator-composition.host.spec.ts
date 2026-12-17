/** Operator Token login and a paired phone share one Connection authentication registry. */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { Context } from '@deepseek-ai/cordis'
import { ConnectionAuthentication, Peer } from '@deepseek-ai/dsh-client-connection'
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import * as Token from '@deepseek-ai/dsh-host-authentication-token'
import { BrowserAuth } from '@deepseek-ai/dsh-host-authentication-token/src/browser-auth.ts'
import type { WebRoute, WebServer } from '@deepseek-ai/dsh-host-webserver'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MobileDevices } from '../src/mobile-devices.ts'
import type {} from '../src/device-types.ts'
import { RecordCredentials } from './token-credentials.ts'

const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

function response(): {
  readonly res: ServerResponse
  readonly state: { status?: number; headers?: Readonly<Record<string, string>> | undefined }
} {
  const state: { status?: number; headers?: Readonly<Record<string, string>> | undefined } = {}
  const res = {
    destroyed: false,
    writeHead(status: number, headers?: Readonly<Record<string, string>>) {
      state.status = status
      state.headers = headers
      return this
    },
    end() {},
  } as ServerResponse
  return { res, state }
}

function request(url: string): IncomingMessage {
  return {
    url,
    method: 'GET',
    headers: { host: 'localhost:3080' },
    socket: { destroyed: false },
  } as IncomingMessage
}

async function harness(): Promise<{
  readonly ctx: Context
  readonly ownerCookie: string
  readonly auth: BrowserAuth
}> {
  const ctx = new Context()
  contexts.push(ctx)
  const credentials = new RecordCredentials()
  const authentication = new ConnectionAuthentication(ctx)
  const webServer = {
    protocol: 'http:',
    host: '127.0.0.1',
    port: 3080,
    register(_route: WebRoute) { return () => {} },
  } as WebServer
  const connection: HostConnectionHandle = {
    authentication,
    browserPeer: new Peer(ctx, { principal: { kind: 'owner' } }),
    allowsRemoteAuthorities: false,
    allowsLaunchTokenExchange: () => true,
    rpc: {
      handle() { throw new Error('no RPC in this fixture') },
      intercept() { throw new Error('no RPC in this fixture') },
    },
    fetch: { register() { throw new Error('no exact routes in this fixture') } },
    createSharedFetchHandler() { throw new Error('no shared fetch in this fixture') },
    admit() { throw new Error('no direct admission in this fixture') },
    createPeer(options) { return new Peer(ctx, options) },
  }
  ctx.provide('credentials', credentials)
  ctx.provide('connection', connection)
  ctx.provide('webServer', webServer)
  ctx.provide('remoteAccess', { registerPolicy: () => () => {} } as never)
  ctx.provide('deviceHub', {
    bind: () => () => {},
    bindLogin: () => () => {},
    observeLifecycle: () => () => {},
    registerLogoutProvider: () => () => {},
    notifyDeviceCredentialsChanged: () => {},
  } as never)

  await ctx.plugin(Token, { cookieMaxAgeDays: 30 }).await()
  await ctx.plugin(MobileDevices, { deviceLifetimeDays: 30 }).await()

  const auth = await BrowserAuth.create(ctx[Context.root], ctx.credentials, 30)
  const target = new URL(auth.authenticatedUrl('http://localhost:3080/'))
  const reply = response()
  const next = vi.fn(async () => {})
  await ctx.waterfall('webserver/request', request(`${target.pathname}${target.search}`), reply.res, next)
  expect(reply.state.status).toBe(303)
  const setCookie = reply.state.headers?.['set-cookie']
  expect(setCookie).toBeDefined()
  return { ctx, ownerCookie: setCookie?.split(';', 1)[0] ?? '', auth }
}

describe('Token and mobile authentication coexistence', () => {
  it('admits the operator browser cookie as owner and the paired device as mobile', async () => {
    const { ctx, ownerCookie } = await harness()
    const owner = ctx.connection.authentication.authenticate({
      headers: { host: 'localhost:3080', cookie: ownerCookie },
    })
    expect('peer' in owner).toBe(true)
    if (!('peer' in owner)) return
    expect(owner.peer.principal).toEqual({ kind: 'owner' })

    const device = await ctx.mobileDevices.register({ label: 'phone' })
    const setCookie = ctx.mobileDevices.issueCookie(
      { headers: { host: 'localhost:3080' } },
      device.id,
    )
    expect(setCookie).toBeDefined()
    const cookie = setCookie?.split(';', 1)[0] ?? ''
    const mobile = ctx.connection.authentication.authenticate({
      headers: { host: 'localhost:3080', cookie },
    })
    expect('peer' in mobile).toBe(true)
    if (!('peer' in mobile)) return
    expect(mobile.peer.principal).toEqual({ kind: 'mobile-device', deviceId: device.id })
    expect(mobile.peer.interactions).toBe('answer')

    // The operator's session stays admitted after the phone's own provider joins the registry.
    const stillOwner = ctx.connection.authentication.authenticate({
      headers: { host: 'localhost:3080', cookie: ownerCookie },
    })
    expect('peer' in stillOwner && stillOwner.peer.principal).toEqual({ kind: 'owner' })
  })
})
