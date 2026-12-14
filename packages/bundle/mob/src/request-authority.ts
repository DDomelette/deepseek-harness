/** Request facts shared by phone-device cookies. */

import type { ConnectionTrustRequest } from '@deepseek-ai/dsh-client-connection'

/**
 * Read one request header from either a Fetch Headers instance or a Node-style header bag.
 * @param headers - request headers in either supported form.
 * @param name - lower-case header name.
 * @returns the header value, or undefined when absent or repeated as a non-string.
 */
export function header(
  headers: ConnectionTrustRequest['headers'],
  name: string,
): string | undefined {
  if (headers instanceof Headers) return headers.get(name) ?? undefined
  const value = headers[name]
  return typeof value === 'string' ? value : undefined
}

/**
 * Canonical authority (`host:port`) a request was addressed to.
 * @param headers - request headers in either supported form.
 * @returns the normalized authority, or undefined when the Host header is absent or invalid.
 */
export function requestAuthority(headers: ConnectionTrustRequest['headers']): string | undefined {
  const host = header(headers, 'host')
  if (host === undefined) return undefined
  try {
    return new URL(`http://${host}`).host
  } catch (_invalidHost) {
    return undefined
  }
}
