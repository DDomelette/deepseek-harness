import { Context } from '@deepseek-ai/cordis'
import type { PeerScope, Principal } from '@deepseek-ai/dsh-typert-protocol'
import { describe, expect, it, vi } from 'vitest'
import { ConnectionAuthentication } from '../src/authentication.ts'
import { HostConnectionService } from '../src/rpc-host.ts'

async function mounted(): Promise<{
  readonly connection: HostConnectionService
  readonly dispose: () => Promise<void>
}> {
  const ctx = new Context()
  const fiber = ctx.plugin((pluginCtx) => {
    new ConnectionAuthentication(pluginCtx); new HostConnectionService(pluginCtx, [])
  })
  await fiber.await()
  return {
    connection: ctx.get('connection') as HostConnectionService,
    dispose: () => fiber.dispose(),
  }
}

const GUEST: Principal = { kind: 'test-guest', guest: 'connection' }

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    /** Test-only non-owner caller shared by the access specs. */
    'test-guest': { readonly kind: 'test-guest'; readonly guest: string }
  }
}

describe('Connection exact Fetch routes', () => {
  it('dispatches owned methods and returns 404 for unclaimed requests', async () => {
    const { connection, dispose: disposeFiber } = await mounted()
    const route = vi.fn(async (request: Request) =>
      Response.json({ query: new URL(request.url).searchParams.get('sessionId') }))
    const dispose = connection.fetch.register({
      path: '/api/session.export',
      methods: ['GET', 'HEAD', 'POST'],
      requestBody: 'streaming',
      fetch: route,
    })
    const shared = connection.createSharedFetchHandler('/api')

    const response = await shared.fetch(new Request(
      'http://host/api/session.export?sessionId=session-1',
    ), connection.browserPeer)
    expect(shared.requestBodyMode({
      method: 'POST', url: new URL('http://host/api/session.export'),
    })).toBe('streaming')
    expect(shared.requestBodyMode({
      method: 'DELETE', url: new URL('http://host/api/session.export'),
    })).toBe('buffered')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ query: 'session-1' })
    expect(route).toHaveBeenCalledOnce()
    const post = await shared.fetch(new Request('http://host/api/session.export', { method: 'POST' }), connection.browserPeer)
    expect(post.status).toBe(200)
    expect(route).toHaveBeenCalledTimes(2)

    await dispose()
    const withdrawn = await shared.fetch(new Request('http://host/api/session.export'), connection.browserPeer)
    expect(withdrawn.status).toBe(404)
    await disposeFiber()
  })

  it('rejects invalid and duplicate registrations, and a mode that contradicts the methods', async () => {
    const { connection, dispose: disposeFiber } = await mounted()
    const fetch = async (): Promise<Response> => new Response()

    expect(() => connection.fetch.register({ path: '/outside', methods: ['GET'], requestBody: 'none', fetch }))
      .toThrow('invalid exact Fetch route')
    expect(() => connection.fetch.register({ path: '/api/session.export', methods: [], requestBody: 'none', fetch }))
      .toThrow('declares no methods')
    expect(() => connection.fetch.register({
      path: '/api/session.export', methods: ['GET', 'GET'], fetch,
      requestBody: 'none',
    })).toThrow('repeats a method')
    // Fetch forbids a body on GET and HEAD, so a body mode there could only
    // reach the bridge as a TypeError; the reverse pairing is equally invalid.
    expect(() => connection.fetch.register({
      path: '/api/session.export', methods: ['GET', 'HEAD'], fetch,
      requestBody: 'buffered',
    })).toThrow("owns only GET and HEAD and must declare requestBody 'none'")
    expect(() => connection.fetch.register({
      path: '/api/session.export', methods: ['POST'], fetch,
      requestBody: 'none',
    })).toThrow("owns POST and cannot declare requestBody 'none'")
    const dispose = connection.fetch.register({
      path: '/api/session.export', methods: ['GET'], fetch,
      requestBody: 'none',
    })
    expect(() => connection.fetch.register({
      path: '/api/session.export', methods: ['HEAD'], fetch,
      requestBody: 'none',
    })).toThrow('already registered')
    await dispose()
    expect(() => connection.fetch.register({
      path: '/api/session.export', methods: ['HEAD'], fetch,
      requestBody: 'none',
    })).not.toThrow()
    await disposeFiber()
  })

  it('lets a non-owner Peer through an exact route only when its access predicate allows it', async () => {
    const { connection, dispose: disposeFiber } = await mounted()
    const guest = connection.createPeer({ principal: GUEST })
    let allowed = false
    const access = vi.fn(async (_request: Request, peer: PeerScope) => {
      await Promise.resolve()
      return allowed && peer.principal.kind === 'test-guest'
    })
    const route = vi.fn(async () => new Response('granted'))
    const disposeRoute = connection.fetch.register({
      path: '/api/session.uploadFileBinary',
      methods: ['POST'],
      requestBody: 'buffered',
      access,
      fetch: route,
    })
    const shared = connection.createSharedFetchHandler('/api')
    const request = (): Request => new Request('http://host/api/session.uploadFileBinary?sessionId=s1', {
      method: 'POST',
    })

    const denied = await shared.fetch(request(), guest)
    expect(denied.status).toBe(403)
    expect(route).not.toHaveBeenCalled()

    allowed = true
    const granted = await shared.fetch(request(), guest)
    expect(granted.status).toBe(200)
    expect(await granted.text()).toBe('granted')
    expect(access).toHaveBeenCalledTimes(2)

    expect((await shared.fetch(request(), connection.browserPeer)).status).toBe(200)
    expect(access).toHaveBeenCalledTimes(2)

    await disposeRoute()
    await disposeFiber()
  })

  it('refuses exact routes to non-owner Peers while the RPC interceptor still receives them', async () => {
    const { connection, dispose: disposeFiber } = await mounted()
    const route = vi.fn(async () => new Response('route'))
    const disposeRoute = connection.fetch.register({
      path: '/api/session.export', methods: ['GET'], requestBody: 'none', fetch: route,
    })
    const peers: PeerScope[] = []
    const disposeInterceptor = connection.rpc.intercept('/api', () => true, async (_endpoint, _payload, _signal, peer) => {
      peers.push(peer)
      return { ok: true, value: null }
    })
    const guest = connection.createPeer({ principal: GUEST })
    const shared = connection.createSharedFetchHandler('/api')

    const refused = await shared.fetch(new Request('http://host/api/session.export'), guest)
    expect(refused.status).toBe(403)
    expect(route).not.toHaveBeenCalled()
    expect((await shared.fetch(new Request('http://host/api/session.export'), connection.browserPeer)).status).toBe(200)

    const rpc = await shared.fetch(new Request('http://host/api/goals/get', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-1', method: 'goals/get', payload: { args: {} } }),
    }), guest)
    expect(rpc.status).toBe(200)
    expect(peers).toEqual([guest])
    await disposeInterceptor()
    await disposeRoute()
    await disposeFiber()
  })
})

describe('Connection in-process Peers', () => {
  it('creates independent Peers that keep their principal and leave with the reading Context', async () => {
    const { connection, dispose } = await mounted()
    const first = connection.createPeer({ principal: GUEST })
    const second = connection.createPeer({ principal: GUEST })
    const owner = connection.createPeer({ principal: { kind: 'owner' } })
    expect(new Set([first.id, second.id, owner.id, connection.browserPeer.id]).size).toBe(4)
    expect(first.principal).toBe(GUEST)
    expect(owner.principal).toEqual({ kind: 'owner' })
    expect(first.ctx).not.toBe(second.ctx)

    const released = vi.fn()
    first.ctx.effect(() => released, 'first Peer registration')
    await first.dispose()
    expect(released).toHaveBeenCalledOnce()
    expect(() => first.ctx.effect(() => () => {})).toThrow()
    // Disposing one Peer leaves the others usable.
    expect(() => second.ctx.effect(() => () => {})()).not.toThrow()

    await dispose()
  })

  it('disposes a created Peer with the plugin that read the Connection', async () => {
    const ctx = new Context()
    const provider = ctx.plugin((pluginCtx) => { new ConnectionAuthentication(pluginCtx); new HostConnectionService(pluginCtx, []) })
    await provider.await()
    let created: PeerScope | undefined
    const consumer = ctx.plugin({
      inject: ['connection'],
      apply: (consumerCtx: Context) => { created = consumerCtx.connection.createPeer({ principal: GUEST }) },
    })
    await consumer.await()
    const lingering = vi.fn()
    created!.ctx.effect(() => lingering, 'consumer Peer registration')
    await consumer.dispose()
    expect(lingering).toHaveBeenCalledOnce()
    expect(() => created!.ctx.effect(() => () => {})).toThrow()
    await provider.dispose()
  })
})
