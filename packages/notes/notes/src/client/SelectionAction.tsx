/**
 * Chat selection actions rendered inside the target selection pill. The Trajectory
 * view keeps the session overlay bubble because target's text-interaction surface
 * only covers the Chat view.
 */
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type {} from '@deepseek-ai/dsh-message-quotes/client'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { MaterialSource } from '../types.ts'
import { anchorAt } from './anchor.ts'
import type { CollectedAnchor } from './anchor.ts'
import { failureLine } from './failure-line.ts'
import type { NotesPanelFailure } from './failure-line.ts'
import type { NotesInjected } from './face.ts'
import type { NotesStore } from './store.ts'
import css from './SelectionAction.module.css'

const UNANCHORED: CollectedAnchor = { seq: null, messageId: null, callId: null }

/** Props of the selection action appended to the Chat selection pill. */
export type NotesSelectionActionProps =
  & PropsRuntime<'conversation.chat.selection-actions'>
  & PropsStore<NotesStore>
  & InjectFace<NotesInjected>
  & PropsLocale<'notes'>

/**
 * Show the notes collection actions for the current Chat text selection.
 * @param props - selection callbacks, session identity, notes commands, and copy.
 * @returns the collection buttons inside the Chat selection pill.
 */
export function NotesSelectionAction({
  sessionId, readText, clearSelection, dismiss, useStore, readSettings, collect, t,
}: NotesSelectionActionProps): ReactNode {
  const actions = useStore(state => state.settings?.actions)
  const [failure, setFailure] = useState<NotesPanelFailure | undefined>(undefined)

  useEffect(() => { readSettings() }, [readSettings])

  const submit = (action: string | null): void => {
    const text = readText()
    if (text === null) {
      dismiss()
      return
    }
    const selection = window.getSelection()
    const anchor = selection !== null && selection.rangeCount > 0
      ? anchorAt(selection.getRangeAt(0).startContainer)
      : UNANCHORED
    const source: MaterialSource = {
      sessionId,
      view: 'chat',
      seq: anchor.seq,
      messageId: anchor.messageId,
      callId: anchor.callId,
      label: t('collect.source'),
    }
    void (async () => {
      const refused = await collect(text, action, source)
      setFailure(refused ?? undefined)
      if (refused === null) {
        clearSelection()
        dismiss()
      }
    })()
  }

  return (
    <>
      <button
        type="button"
        className={css.action}
        data-notes-collect
        onPointerDown={(event) => { event.preventDefault() }}
        onClick={() => { submit(null) }}
      >
        {t('collect.add')}
      </button>
      {(actions ?? []).map(action => (
        <button
          key={action.id}
          type="button"
          className={css.action}
          data-notes-collect-action={action.id}
          onPointerDown={(event) => { event.preventDefault() }}
          onClick={() => { submit(action.id) }}
        >
          {action.label}
        </button>
      ))}
      {failure === undefined
        ? null
        : (
          <span className={css.failure} data-notes-collect-failure={failure.code}>
            {failureLine(t, failure)}
          </span>
        )}
    </>
  )
}
