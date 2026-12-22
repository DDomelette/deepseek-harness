# Agent Note: Webserver registrations release by identity, and resources declare their methods and font MIME types

Status: implemented

English | [中文](2026-10-07-webserver-registration-identity-and-index-miss.zh.md)

## Problem

Each of the webserver's three registries released its entry by key: `register` and `registerUpgrade` deleted by path, and `registerFallback` cleared the seat unconditionally. A disposer that ran after its owner had already been replaced therefore removed whatever held the path — or the seat — at that moment, which is a live route disappearing under a running server.

The fallback seat exposed a second problem while fixing the first. A Cordis service method runs with a `this` the framework resolves through the calling Context, so reading `this.fallback` inside a disposer runs against a Context that has already been disposed by the time the disposer is called; the comparison then reads `undefined` and the seat is never released. The registration-time write, by contrast, reaches the service instance, so the stale seat stayed claimed and a later owner could not register.

The resource fallback's 405 named no methods, leaving a client to guess which request would work. The MIME table omitted the `.woff2`, `.woff`, and `.ttf` fonts the shipped dist actually contains, so browsers received them as `application/octet-stream`; the `.png` image type was already present.

## Decision

Every registration releases itself only while it is still the registered value: the route tables compare the stored route against the one the disposer was created for, and the fallback seat stores the registered fallback — a handler function, or an object declaring `handler` or `resource` with optional auth — in a one-key holder object that the registration captures. The holder makes the comparison independent of `this`, because the closure keeps the object rather than reading a field through a Context that may be gone.

The resource fallback answers `405` with `Allow: GET, HEAD`, the methods that seat serves.

The MIME table maps `.woff2`, `.woff`, and `.ttf` to `font/woff2`, `font/woff`, and `font/ttf`; the existing `.png` mapping remains `image/png`.

## Alternatives considered

**Delete by key and accept the replacement race.** Rejected: a late disposer silently withdrawing a live route is a request-serving failure with no visible cause, and the identity comparison costs one read.

**Keep `this.fallback` and guard with the raw service instance.** Rejected: reaching the instance means depending on Cordis traceable-proxy internals; a holder captured at registration uses only the published behavior.

## Consequences

A registration outlives any disposer that is not its own, including a second call to a disposer that already ran. A seat that is released stays released, so a replacement owner can claim it. Clients that probe the shell learn which methods the resource fallback answers. Fonts reach browsers typed instead of as opaque downloads. The registration, 405, and font items this note owns are marked fixed in the [pairing backlog](../../proposed/bug-fix/2026-10-06-phone-access-and-web-surface-defect-backlog.md).
