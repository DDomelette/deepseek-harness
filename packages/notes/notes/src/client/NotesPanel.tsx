/**
 * The notes panel: the conversations the Host recorded, the materials of the
 * one it shows, and the detail of the material the reader opened.
 *
 * Two columns while the panel is wide enough for both, and one at a time below
 * that — the list, or the open material with a way back. The switch is a
 * container query over the panel's own width, so the panel follows its pane
 * rather than the window. The navigation bar shows its tool labels only while
 * both columns fit; below the switch the same controls carry icons alone, and
 * the conversation trigger keeps a floor of readable title before it
 * ellipsizes.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClipboardEvent, ReactNode } from 'react'
import {
  Button, IconArchiveOutlineMedium, IconFullscreenOutlineMedium, IconListPenOutlineMedium,
  IconPanelLeftOutlineMedium, IconPaperclipOutlineMedium, IconPlusOutlineMedium, IconRefreshOutlineMedium,
  IconSettingsOutlineMedium, Menu, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  InjectFace, PropsLocale, PropsRuntime, PropsStore,
} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { NotesSessionSummary, NoteSessionId, MaterialSource } from '../types.ts'
import { failureLine } from './failure-line.ts'
import type { NotesInjected, NotesPanelInjected } from './face.ts'
import { IMAGE_TYPES, readImage } from './image.ts'
import { MaterialDetail } from './MaterialDetail.tsx'
import { MaterialList } from './MaterialList.tsx'
import { NotesSettingsCard } from './NotesSettingsCard.tsx'
import type { NotesStore } from './store.ts'
import { WorkspaceGate } from './WorkspaceGate.tsx'
import css from './NotesPanel.module.css'

/** Which command one entry of the conversation menu asks for. */
export interface SessionIntent {
  /** `open` shows a listed conversation; `restore` brings an archived one back. */
  readonly kind: 'open' | 'restore'
  /** The conversation the entry names. */
  readonly id: NoteSessionId
}

/**
 * What picking one conversation-menu entry means.
 *
 * The menu reports its entry ids as plain strings, so the mapping back to a
 * conversation is here rather than in the component: an id the Host no longer
 * lists asks for nothing.
 * @param id - the entry the reader picked.
 * @param listed - the conversations the Host lists.
 * @param archived - the archived conversations the Host lists.
 * @returns the command to run, or null when the entry names neither.
 */
export function sessionIntent(
  id: string,
  listed: readonly NotesSessionSummary[],
  archived: readonly NotesSessionSummary[],
): SessionIntent | null {
  const open = listed.find(session => session.id === id)
  if (open !== undefined) return { kind: 'open', id: open.id }
  const restore = archived.find(session => session.id === id)
  if (restore !== undefined) return { kind: 'restore', id: restore.id }
  return null
}

/** The panel's props: its tab, the shared store and commands, and copy. */
export type NotesPanelProps =
  & PropsRuntime<'sidebar.right.pane.tab'>
  & PropsStore<NotesStore>
  & InjectFace<NotesPanelInjected>
  & PropsLocale<'notes'>

/**
 * The notes tab's body, registered under `sidebar.right.pane.tab` as `notes`.
 * @param props - composed slot props.
 * @returns the panel, or the reason it has nothing to show.
 */
export function NotesPanel({
  sessionId, useStore, useTabInfo, actions, load, refresh, createConversation, openSession,
  archiveSession, restoreSession, select, saveText, rename, analyze, ask, archive, restore, reorder,
  present, readSettings, saveSettings, pickDirectory, listDirectories, createDirectory, loadModels,
  collect, addImage, remove, useNotesSettled, t,
}: NotesPanelProps): ReactNode {
  const state = useStore(value => value)
  const { tab, panel } = useTabInfo()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const settled = useNotesSettled(value => value)
  const settledRead = useRef(settled)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  useEffect(() => {
    load()
    // The rows name their collection action and the detail echoes its prompt
    // template, so the section is read when the panel opens rather than when
    // the settings card does. The face reads it once per instance either way.
    readSettings()
  }, [load, readSettings])
  useEffect(() => {
    // A settlement the Host forwarded since the last look: the material's answer
    // is in the log now, and only a fresh read of the conversations, their
    // materials, and the open thread brings it into what the panel shows.
    if (settled === settledRead.current) return
    settledRead.current = settled
    refresh()
  }, [refresh, settled])
  const commands: NotesInjected = {
    load, refresh, createConversation, openSession, archiveSession, restoreSession,
    select, saveText, rename, analyze, ask, archive, restore, reorder, present,
    readSettings, saveSettings, pickDirectory, listDirectories, createDirectory, loadModels, collect, addImage, remove,
  }
  const active = state.sessions.find(session => session.id === state.activeId)
  const selected = state.materials.find(row => row.id === state.selected)
  // An unread or unavailable section leaves the badges without labels and the
  // detail without a template; the Host still applies the action it names.
  const collectionActions = state.settings?.actions ?? []
  const sessions = [
    ...state.sessions.map(session => ({ session, archived: false })),
    ...state.archived.map(session => ({ session, archived: true })),
  ]
  const selectSession = useCallback((id: string): void => {
    setHistoryOpen(false)
    const intent = sessionIntent(id, state.sessions, state.archived)
    /* v8 ignore next -- the menu offers the ids this listing just built. */
    if (intent === null) return
    if (intent.kind === 'restore') restoreSession(intent.id)
    else openSession(intent.id)
  }, [openSession, restoreSession, state.archived, state.sessions])
  const closeHistory = useCallback((): void => { setHistoryOpen(false) }, [])
  const closeSettings = useCallback((): void => { setSettingsOpen(false) }, [])
  /** The source stamp a screenshot collected in the panel carries: no row. */
  const panelImageSource = (): MaterialSource => ({
    sessionId,
    view: 'chat',
    seq: null,
    messageId: null,
    callId: null,
    label: t('panel.image'),
  })
  /** Collect one image file the panel took in, through the picker or a paste. */
  async function collectImage(file: File): Promise<void> {
    const image = await readImage(file)
    if ('code' in image) {
      actions.refused(image)
      return
    }
    const failure = await addImage(image.data, image.mediaType, panelImageSource(), null)
    if (failure !== null) actions.refused(failure)
  }
  /**
   * Collect the screenshot a paste carries.
   *
   * The listener sits on the panel rather than on the document: a paste in the
   * conversation's composer is an attachment for the model, and the notes must
   * not take it. A paste carrying no image keeps its own default behavior.
   * @param event - the paste, as React reports it.
   */
  const paste = (event: ClipboardEvent<HTMLDivElement>): void => {
    const item = Array.from(event.clipboardData.items).find(candidate => candidate.kind === 'file')
    const file = item?.getAsFile() ?? null
    if (file === null) return
    event.preventDefault()
    void collectImage(file)
  }
  // No workspace, no panel: a conversation cannot start without one, so until
  // the section names a directory the gate is the whole panel. An unread or
  // refused settings read is not the gate — the usual content wears its own
  // loading and failure lines.
  if (state.settings?.workspace === null) {
    return (
      <div className={css.panel} data-notes-panel>
        <WorkspaceGate commands={commands} t={t} />
      </div>
    )
  }
  return (
    <div
      className={css.panel}
      data-notes-panel
      data-notes-selected={selected === undefined ? undefined : ''}
      data-notes-loading={state.loading ? '' : undefined}
      onPaste={paste}
    >
      <div className={css.bar}>
        {selected !== undefined && (
          <button
            type="button"
            className={css.back}
            aria-label={t('detail.back')}
            data-notes-back
            onClick={() => { select(null) }}
          >
            ←
          </button>
        )}
        {selected === undefined && active !== undefined && (
          <Menu
            open={historyOpen}
            anchor={(
              <button
                type="button"
                className={css.conversation}
                aria-haspopup="menu"
                data-notes-history
                onClick={() => { setHistoryOpen(open => !open) }}
              >
                <span className={css.conversationTitle}>{active.title}</span>
                <span className={css.caret} aria-hidden>▾</span>
              </button>
            )}
            items={sessions.map(({ session, archived }) => ({
              id: session.id,
              label: archived ? t('panel.archivedItem', { title: session.title }) : session.title,
            }))}
            selectedId={active.id}
            onSelect={selectSession}
            onClose={closeHistory}
            align="start"
            dense
          />
        )}
        {selected !== undefined && <span className={css.title} data-notes-title>{t('detail.title')}</span>}
        {selected === undefined && active === undefined && (
          <span className={css.title} data-notes-title>{t('tab.title')}</span>
        )}
        {active !== undefined && selected === undefined && (
          <span className={css.count}>{t('panel.materials', { count: state.materials.length })}</span>
        )}
        <span className={css.spacer} />
        {active !== undefined && selected === undefined && (
          <Tooltip label={t('panel.archiveSession')} side="bottom" delayMs={500}>
            <button
              type="button"
              className={css.tool}
              aria-label={t('panel.archiveSession')}
              data-notes-archive-session
              onClick={() => { archiveSession(active.id) }}
            >
              <IconArchiveOutlineMedium size={14} />
              <span className={css.toolLabel}>{t('panel.archive')}</span>
            </button>
          </Tooltip>
        )}
        {selected === undefined && active !== undefined && (
          <Tooltip label={t('panel.addImage')} side="bottom" delayMs={500}>
            <button
              type="button"
              className={css.tool}
              aria-label={t('panel.addImage')}
              data-notes-add-image
              onClick={() => { fileRef.current?.click() }}
            >
              <IconPaperclipOutlineMedium size={14} />
              <span className={css.toolLabel}>{t('panel.image')}</span>
            </button>
          </Tooltip>
        )}
        {selected === undefined && (
          <Tooltip label={t('panel.create')} side="bottom" delayMs={500}>
            <button
              type="button"
              className={css.tool}
              aria-label={t('panel.create')}
              data-notes-new
              onClick={createConversation}
            >
              <IconPlusOutlineMedium size={14} />
              <span className={css.toolLabel}>{t('panel.create')}</span>
            </button>
          </Tooltip>
        )}
        <Tooltip label={panel.isFloating ? t('panel.dock') : t('panel.float')} side="bottom" delayMs={500}>
          <button
            type="button"
            className={css.tool}
            aria-label={panel.isFloating ? t('panel.dock') : t('panel.float')}
            data-notes-present={panel.isFloating ? 'dock' : 'float'}
            onClick={() => { present(tab.id, panel.id, panel.isFloating) }}
          >
            {panel.isFloating ? <IconPanelLeftOutlineMedium size={14} /> : <IconFullscreenOutlineMedium size={14} />}
            <span className={css.toolLabel}>{panel.isFloating ? t('panel.dock') : t('panel.float')}</span>
          </button>
        </Tooltip>
        <Tooltip label={t('panel.settings')} side="bottom" delayMs={500}>
          <button
            type="button"
            className={css.tool}
            aria-label={t('panel.settings')}
            data-notes-settings-open
            onClick={() => {
              setSettingsOpen(true)
              readSettings()
            }}
          >
            <IconSettingsOutlineMedium size={14} />
            <span className={css.toolLabel}>{t('panel.settings')}</span>
          </button>
        </Tooltip>
        <Tooltip label={t('panel.refresh')} side="bottom" delayMs={500}>
          <button
            type="button"
            className={css.tool}
            aria-label={t('panel.refresh')}
            data-notes-refresh
            onClick={refresh}
          >
            <IconRefreshOutlineMedium size={14} />
            <span className={css.toolLabel}>{t('panel.refresh')}</span>
          </button>
        </Tooltip>
      </div>
      <div className={css.body}>
        {state.failure !== undefined && (
          <p className={css.failure} data-notes-failure={state.failure.code}>
            {failureLine(t, state.failure)}
          </p>
        )}
        {state.failure === undefined && state.notice !== undefined && (
          <p className={css.notice} data-notes-notice={state.notice.code}>
            {failureLine(t, state.notice)}
          </p>
        )}
        {state.failure === undefined && active === undefined && (
          <div className={css.empty} data-notes-empty>
            <p className={css.emptyLine}>{t('panel.empty')}</p>
            <Button variant="primary" data-notes-create onClick={createConversation}>
              {t('panel.create')}
            </Button>
          </div>
        )}
        {state.failure === undefined && active !== undefined && (
          <div className={css.columns}>
            <MaterialList
              materials={state.materials}
              archived={state.archivedMaterials}
              selected={state.selected}
              actions={collectionActions}
              commands={commands}
              t={t}
            />
            {selected !== undefined && (
              <MaterialDetail
                // The pane's own state — an unsaved draft, the copy feedback,
                // the locate hint — belongs to the material it was made in, and
                // the list stays mounted beside it while the reader switches.
                key={selected.id}
                material={selected}
                thread={state.thread}
                threadLoading={state.threadLoading}
                threadFailure={state.threadFailure}
                actions={collectionActions}
                commands={commands}
                t={t}
              />
            )}
            {selected === undefined && (
              <div className={css.detailEmpty} data-notes-detail-empty>
                <IconListPenOutlineMedium size={24} />
                <p className={css.detailEmptyLine}>{t('detail.empty')}</p>
              </div>
            )}
          </div>
        )}
        {state.loading && <p className={css.loading} data-notes-reading>{t('panel.loading')}</p>}
      </div>
      {settingsOpen && (
        <NotesSettingsCard
          settings={state.settings}
          loading={state.settingsLoading}
          failure={state.settingsFailure}
          commands={commands}
          t={t}
          close={closeSettings}
        />
      )}
      {active !== undefined && selected === undefined && (
        <input
          ref={fileRef}
          type="file"
          accept={IMAGE_TYPES.join(',')}
          hidden
          data-notes-image-input
          onChange={(event) => {
            const file = event.target.files?.[0]
            // A file input keeps its value, so picking the same image twice
            // would otherwise fire no change event.
            event.target.value = ''
            if (file === undefined) return
            void collectImage(file)
          }}
        />
      )}
    </div>
  )
}
