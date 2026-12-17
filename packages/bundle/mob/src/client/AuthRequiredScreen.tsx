/**
 * The overlay for a non-loopback browser whose device credential lapses while
 * the application page is open. Target Hosts answer a fresh unauthenticated
 * document with their minimal 401 instead of the shell, so the current live
 * path is the connection failure; the boot-fact path remains for a page a
 * future mob-owned prompt serves without an accepted session. Its own cookie
 * is the only LAN credential, so the screen states that the computer has to
 * create a new pairing code.
 */
// Type-only: pulls the frame's slot declarations (shell.overlay).
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: the client Connection merge and its failure vocabulary.
import type { ConnectionFailure } from '@deepseek-ai/dsh-client-connection/client'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './AuthRequiredScreen.module.css'

/** Injected face: the reload that picks up a device cookie earned meanwhile. */
export interface AuthRequiredScreenInjected {
  /** Reload this page, so a device cookie obtained since it was served authenticates it. */
  reload: () => void
  /** Whether this document was served without an accepted session. */
  refused: boolean
  hooks: {
    /** The live connection failure, so a credential that lapses later states its reason here. */
    connectionFailure: ObservableSnapshot<ConnectionFailure | undefined>
  }
}

/** Composed props: the overlay seat's runtime share, the pairing dictionary, and the injected face. */
export type AuthRequiredScreenProps =
  & PropsRuntime<'shell.overlay'>
  & PropsLocale<'pair.mobile'>
  & InjectFace<AuthRequiredScreenInjected>

/**
 * Read the auth-required boot fact from a shell that carried it.
 * @returns true only when a Host or mob-owned page set the global fact. The
 * target 0.3.0 `frontend-static` does not set it; the live credential-failure
 * overlay does not depend on it.
 */
export function authRequiredBootFact(): boolean {
  return Reflect.get(globalThis, '__DSH_AUTH_REQUIRED__') === true
}

/**
 * Render the session-required screen.
 * @param props - composed slot props, the injected reload, and the live failure hook.
 * @returns the screen element tree, or null while this session still works.
 */
export function AuthRequiredScreen({ t, reload, refused, useConnectionFailure }: AuthRequiredScreenProps) {
  // The phone's collapsed rail hides the sidebar's connection indicator, so a
  // credential that lapses after the page loaded is stated here instead.
  const reason = useConnectionFailure(failure => failure?.reason)
  if (!refused && reason !== 'auth') return null
  return (
    <div className={css.screen} data-auth-required-screen>
      <div className={css.card}>
        <div className={css.title}>{t('authTitle')}</div>
        <p className={css.body} role="status">{t('authBody')}</p>
        <button className={css.reload} type="button" onClick={reload}>{t('authReload')}</button>
      </div>
    </div>
  )
}
