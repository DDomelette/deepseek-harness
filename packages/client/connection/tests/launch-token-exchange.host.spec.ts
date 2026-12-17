/** Transport admission for the process launch-token exchange. */
import { Context } from '@deepseek-ai/cordis'
import type { WebServer } from '@deepseek-ai/dsh-host-webserver'
import { afterEach, describe, expect, it } from 'vitest'
import { ConnectionAuthentication } from '../src/authentication.ts'
import { HostConnectionService } from '../src/rpc-host.ts'
import type { ConnectionTrustRequest } from '../src/rpc.ts'

const roots: Context[] = []
afterEach(async () => { for (const root of roots.splice(0)) await root.fiber.dispose() })

function connection(options: {
  trustedHosts?: readonly string[]
  host?: string
  protocol?: 'http:' | 'https:'
} = {}): HostConnectionService {
  const ctx = new Context()
  roots.push(ctx)
  new ConnectionAuthentication(ctx)
  if (options.host !== undefined) {
    ctx.provide('webServer', { host: options.host, protocol: options.protocol ?? 'http:' } as WebServer)
  }
  return new HostConnectionService(ctx, options.trustedHosts ?? [])
}

function request(
  host: string,
  address?: string,
  headers: Record<string, string> = {},
): ConnectionTrustRequest {
  return {
    headers: { host, ...headers },
    socket: address === undefined
      ? { destroyed: false }
      : { destroyed: false, remoteAddress: address },
  }
}

describe('HostConnectionService launch-token transport admission', () => {
  it('admits a loopback authority only from an observed loopback TCP peer', () => {
    const service = connection()
    for (const host of ['127.0.0.1:3080', 'localhost:3080', '[::1]:3080']) {
      for (const address of ['127.0.0.1', '127.8.9.10', '::1', '::ffff:127.0.0.1']) {
        expect(service.allowsLaunchTokenExchange(request(host, address)), `${host} ${address}`).toBe(true)
      }
      for (const address of ['192.168.1.6', '::ffff:192.168.1.6', 'invalid']) {
        expect(service.allowsLaunchTokenExchange(request(host, address)), `${host} ${address}`).toBe(false)
      }
      expect(service.allowsLaunchTokenExchange(request(host))).toBe(false)
    }
    expect(service.allowsLaunchTokenExchange({ headers: { host: '127.0.0.1:3080' } })).toBe(false)
  })

  it('keeps the loopback peer requirement when loopback is also declared', () => {
    const service = connection({ trustedHosts: ['127.0.0.1'], host: '127.0.0.1' })
    expect(service.allowsLaunchTokenExchange(request('127.0.0.1:3080', '192.168.1.6'))).toBe(false)
    expect(service.allowsLaunchTokenExchange(request('127.0.0.1:3080', '127.0.0.1'))).toBe(true)
  })

  it('refuses an undeclared authority even from a loopback peer', () => {
    const service = connection({ host: '127.0.0.1' })
    expect(service.allowsLaunchTokenExchange(request('192.168.1.5:3080', '192.168.1.6'))).toBe(false)
    expect(service.allowsLaunchTokenExchange(request('evil.example:3080', '127.0.0.1'))).toBe(false)
    expect(service.allowsLaunchTokenExchange(request('bad host', '127.0.0.1'))).toBe(false)
  })

  it('admits the listener bind authority and refuses a different host or exact port', () => {
    const bare = connection({ host: '192.168.1.5' })
    expect(bare.allowsLaunchTokenExchange(request('192.168.1.5:3080', '192.168.1.6'))).toBe(true)
    expect(bare.allowsLaunchTokenExchange(request('192.168.1.5:9999', '192.168.1.6'))).toBe(true)
    expect(bare.allowsLaunchTokenExchange(request('192.168.1.6:3080', '192.168.1.6'))).toBe(false)
    const exact = connection({ host: '192.168.1.5:3080' })
    expect(exact.allowsLaunchTokenExchange(request('192.168.1.5:3080', '192.168.1.6'))).toBe(true)
    expect(exact.allowsLaunchTokenExchange(request('192.168.1.5:9999', '192.168.1.6'))).toBe(false)
  })

  it('admits configured trusted authorities and refuses undeclared ports', () => {
    const service = connection({ trustedHosts: ['harness.internal', 'exact.example:3080'] })
    expect(service.allowsLaunchTokenExchange(request('harness.internal:8443', '192.168.1.6'))).toBe(true)
    expect(service.allowsLaunchTokenExchange(request('exact.example:3080', '192.168.1.6'))).toBe(true)
    expect(service.allowsLaunchTokenExchange(request('exact.example:9999', '192.168.1.6'))).toBe(false)
    expect(service.allowsLaunchTokenExchange(request('other.example:3080', '192.168.1.6'))).toBe(false)
  })

  it('uses the listener protocol for a declared default-port authority', () => {
    const service = connection({
      trustedHosts: ['harness.internal:443'],
      host: '192.168.1.5',
      protocol: 'https:',
    })
    expect(service.allowsLaunchTokenExchange(request('harness.internal', '192.168.1.6'))).toBe(true)
    expect(service.allowsLaunchTokenExchange(request('harness.internal:444', '192.168.1.6'))).toBe(false)
  })

  it('requires the Host/Origin fence for every admitted authority', () => {
    const trusted = connection({ trustedHosts: ['harness.internal'] })
    expect(trusted.allowsLaunchTokenExchange(request(
      'harness.internal:3080', '192.168.1.6', { origin: 'http://harness.internal:3080' },
    ))).toBe(true)
    expect(trusted.allowsLaunchTokenExchange(request(
      'harness.internal:3080', '192.168.1.6', { origin: 'http://evil.example' },
    ))).toBe(false)
    expect(trusted.allowsLaunchTokenExchange(request(
      'harness.internal:3080', '192.168.1.6', { 'sec-fetch-site': 'cross-site' },
    ))).toBe(false)
    const local = connection()
    expect(local.allowsLaunchTokenExchange(request(
      '127.0.0.1:3080', '127.0.0.1', { origin: 'http://127.0.0.1:3080' },
    ))).toBe(true)
    expect(local.allowsLaunchTokenExchange(request(
      '127.0.0.1:3080', '127.0.0.1', { origin: 'http://evil.example' },
    ))).toBe(false)
    expect(local.allowsLaunchTokenExchange(request(
      '127.0.0.1:3080', '127.0.0.1', { 'sec-fetch-site': 'cross-site' },
    ))).toBe(false)
  })
})
