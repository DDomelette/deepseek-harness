/**
 * The material list: one row per material, the order the reader drags them
 * into, and the archived bucket under them.
 *
 * A row's title is the reader's own rename or the body's first line, with the
 * text below it as the preview. A row's tail handles — archive it, or open the
 * menu that renames it — open at the card's right end while the row is hovered
 * or focused, the text yielding to them. The drop line marks where a dragged
 * row would land, and the order it produces is the complete list the Host's
 * reorder takes — never a pair of neighbours, so a drop cannot depend on what
 * the list looked like when the drag began.
 */
import { useCallback, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, FocusEvent, KeyboardEvent, ReactNode } from 'react'
import { Button, IconEllipsisOutlineMedium, Input, Menu, Modal, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { MaterialId, NotesActionView, NotesMaterialSummary } from '../types.ts'
import { actionBadge } from './actions.ts'
import type { ActionBadge } from './actions.ts'
import type { NotesInjected } from './face.ts'
import { materialTitle } from './title.ts'
import css from './MaterialList.module.css'

/** The list's props: both buckets, the open material, and the panel's commands. */
export interface MaterialListProps {
  /** Listed materials, top-most first. */
  readonly materials: readonly NotesMaterialSummary[]
  /** Archived materials, most recently archived first. */
  readonly archived: readonly NotesMaterialSummary[]
  /** Material whose detail is open. */
  readonly selected: MaterialId | null
  /** Collection actions the settings section lists, for each row's badge. */
  readonly actions: readonly NotesActionView[]
  /** The panel's commands. */
  readonly commands: NotesInjected
  /** Namespace-bound translate. */
  readonly t: PropsLocale<'notes'>['t']
}

/**
 * The order one drop produces.
 * @param materials - the visible materials, top first.
 * @param id - the material being moved.
 * @param index - the row it was dropped on.
 * @returns the complete order, or null when the drop changes nothing.
 */
export function orderAfter(
  materials: readonly NotesMaterialSummary[],
  id: MaterialId,
  index: number,
): MaterialId[] | null {
  const ids = materials.map(row => row.id)
  const from = ids.indexOf(id)
  if (from < 0 || from === index) return null
  const next = [...ids]
  next.splice(from, 1)
  next.splice(index, 0, id)
  return next
}

/**
 * The list and its archived bucket.
 * @param props - both buckets, the open material, and the panel's commands.
 * @returns the list.
 */
export function MaterialList({
  materials, archived, selected, actions, commands, t,
}: MaterialListProps): ReactNode {
  const [dragging, setDragging] = useState<MaterialId | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [menuFor, setMenuFor] = useState<MaterialId | null>(null)
  const [renaming, setRenaming] = useState<MaterialId | null>(null)
  const [draft, setDraft] = useState('')
  const rows = materials.map(row => ({ row, badge: actionBadge(row.action, actions) }))
  const renameRow = renaming === null ? undefined : materials.find(row => row.id === renaming)
  const trimmed = draft.trim()
  const closeRename = useCallback((): void => { setRenaming(null) }, [])
  const confirmRename = useCallback((id: MaterialId): void => {
    if (trimmed === '') return
    commands.rename(id, trimmed)
    setRenaming(null)
  }, [commands.rename, trimmed])
  const startDrag = useCallback((id: MaterialId): void => { setDragging(id) }, [])
  const endDrag = useCallback((): void => {
    setDragging(null)
    setDropAt(null)
  }, [])
  const overRow = useCallback((index: number): void => { setDropAt(index) }, [])
  const drop = useCallback((index: number): void => {
    if (dragging === null) return
    const next = orderAfter(materials, dragging, index)
    if (next !== null) commands.reorder(next)
    setDragging(null)
    setDropAt(null)
  }, [commands.reorder, dragging, materials])
  const toggleMenu = useCallback((id: MaterialId): void => {
    setMenuFor(open => (open === id ? null : id))
  }, [])
  const closeMenu = useCallback((): void => { setMenuFor(null) }, [])
  const beginRename = useCallback((row: NotesMaterialSummary): void => {
    setMenuFor(null)
    setDraft(materialTitle(row))
    setRenaming(row.id)
  }, [])
  return (
    <>
      <ul className={css.list} data-notes-materials>
        {rows.map(({ row, badge }, index) => (
          <MaterialRow
            key={row.id}
            row={row}
            badge={badge}
            index={index}
            selected={row.id === selected}
            dropTarget={dragging !== null && dropAt === index}
            menuOpen={menuFor === row.id}
            commands={commands}
            t={t}
            onDragStart={startDrag}
            onDragEnd={endDrag}
            onDragOver={overRow}
            onDrop={drop}
            onToggleMenu={toggleMenu}
            onCloseMenu={closeMenu}
            onBeginRename={beginRename}
          />
        ))}
        {materials.length === 0 && (
          <li className={css.emptyLine} data-notes-no-materials>{t('panel.noMaterials')}</li>
        )}
        {archived.length > 0 && (
          <li className={css.archivedSection} data-notes-archived>
            <button
              type="button"
              className={css.archivedToggle}
              aria-expanded={showArchived}
              data-notes-archived-toggle
              onClick={() => { setShowArchived(open => !open) }}
            >
              {t('panel.archived', { count: archived.length })}
            </button>
            {showArchived && archived.map(row => (
              <button
                key={row.id}
                type="button"
                className={css.archivedRow}
                data-notes-restore={row.id}
                onClick={() => { commands.restore(row.id) }}
              >
                <span className={css.rowPreview}>{row.text ?? t('source.image')}</span>
                <span className={css.rowSource}>{t('panel.restore')}</span>
              </button>
            ))}
          </li>
        )}
      </ul>
      {renaming !== null && renameRow !== undefined && (
        <RenameDialog
          id={renaming}
          draft={draft}
          trimmed={trimmed}
          onClose={closeRename}
          onConfirm={confirmRename}
          onDraftChange={setDraft}
          t={t}
        />
      )}
    </>
  )
}

/** One listed material, with its row chrome and tail handles. */
function MaterialRow({
  row, badge, index, selected, dropTarget, menuOpen, commands, t,
  onDragStart, onDragEnd, onDragOver, onDrop, onToggleMenu, onCloseMenu, onBeginRename,
}: {
  readonly row: NotesMaterialSummary
  readonly badge: ActionBadge | null
  readonly index: number
  readonly selected: boolean
  readonly dropTarget: boolean
  readonly menuOpen: boolean
  readonly commands: NotesInjected
  readonly t: PropsLocale<'notes'>['t']
  readonly onDragStart: (id: MaterialId) => void
  readonly onDragEnd: () => void
  readonly onDragOver: (index: number) => void
  readonly onDrop: (index: number) => void
  readonly onToggleMenu: (id: MaterialId) => void
  readonly onCloseMenu: () => void
  readonly onBeginRename: (row: NotesMaterialSummary) => void
}): ReactNode {
  const select = useCallback((): void => { commands.select(row.id) }, [commands.select, row.id])
  const archive = useCallback((): void => { commands.archive(row.id) }, [commands.archive, row.id])
  const toggleMenu = useCallback((): void => { onToggleMenu(row.id) }, [onToggleMenu, row.id])
  const beginRename = useCallback((): void => { onBeginRename(row) }, [onBeginRename, row])
  const dragStart = useCallback((): void => { onDragStart(row.id) }, [onDragStart, row.id])
  const dragEnd = useCallback((): void => { onDragEnd() }, [onDragEnd])
  const dragOver = useCallback((event: DragEvent<HTMLLIElement>): void => {
    event.preventDefault()
    onDragOver(index)
  }, [index, onDragOver])
  const drop = useCallback((event: DragEvent<HTMLLIElement>): void => {
    event.preventDefault()
    onDrop(index)
  }, [index, onDrop])
  return (
    <li
      className={css.row}
      draggable
      data-notes-material={row.id}
      data-notes-status={row.status}
      data-notes-open={selected ? '' : undefined}
      data-notes-drop={dropTarget ? '' : undefined}
      onDragStart={dragStart}
      onDragEnd={dragEnd}
      onDragOver={dragOver}
      onDrop={drop}
    >
      <button
        type="button"
        className={css.rowButton}
        aria-current={selected}
        data-notes-select={row.id}
        onClick={select}
      >
        <span className={css.dot} data-notes-dot={row.status} />
        <span className={css.rowText}>
          <span className={css.rowHead}>
            <span className={css.rowTitle}>{materialTitle(row)}</span>
            {badge !== null && (
              <span className={css.rowAction} data-notes-action={badge.id}>
                <Tag tone="neutral">{badge.label}</Tag>
              </span>
            )}
          </span>
          <span className={css.rowPreview}>{row.text ?? t('source.image')}</span>
        </span>
      </button>
      <span className={css.handles}>
        <Button
          size="sm"
          variant="outline"
          className={css.handle}
          aria-label={t('panel.archive')}
          data-notes-archive-material={row.id}
          onClick={archive}
        >
          {t('panel.archive')}
        </Button>
        <Menu
          open={menuOpen}
          anchor={(
            <Button
              size="sm"
              variant="outline"
              className={css.handle}
              aria-label={t('list.rowMenu')}
              data-notes-row-menu={row.id}
              onClick={toggleMenu}
            >
              <IconEllipsisOutlineMedium />
            </Button>
          )}
          items={[{ id: 'rename', label: t('list.rename') }]}
          onSelect={beginRename}
          onClose={onCloseMenu}
          align="end"
          portal
          dense
        />
      </span>
    </li>
  )
}

/** The rename dialog for one row. */
function RenameDialog({
  id, draft, trimmed, onClose, onConfirm, onDraftChange, t,
}: {
  readonly id: MaterialId
  readonly draft: string
  readonly trimmed: string
  readonly onClose: () => void
  readonly onConfirm: (id: MaterialId) => void
  readonly onDraftChange: (value: string) => void
  readonly t: PropsLocale<'notes'>['t']
}): ReactNode {
  const composing = useRef(false)
  const focus = useCallback((event: FocusEvent<HTMLInputElement>): void => {
    event.target.select()
  }, [])
  const change = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    onDraftChange(event.target.value)
  }, [onDraftChange])
  const compositionStart = useCallback((): void => { composing.current = true }, [])
  const compositionEnd = useCallback((): void => { composing.current = false }, [])
  const keyDown = useCallback((event: KeyboardEvent<HTMLInputElement>): void => {
    // An IME candidate window owns Enter while it composes.
    if (event.key === 'Enter' && !composing.current) {
      event.preventDefault()
      onConfirm(id)
    }
  }, [id, onConfirm])
  const save = useCallback((): void => { onConfirm(id) }, [id, onConfirm])
  return (
    <Modal
      open
      onClose={onClose}
      title={t('list.renameTitle')}
      closeLabel={t('list.cancel')}
      footer={(
        <>
          <Button variant="outline" onClick={onClose}>{t('list.cancel')}</Button>
          {/* A blank title is no title; the body-derived one stays meanwhile. */}
          <Button variant="primary" disabled={trimmed === ''} data-notes-rename-save onClick={save}>
            {t('list.save')}
          </Button>
        </>
      )}
    >
      <Input
        aria-label={t('list.renameField')}
        data-notes-rename-input
        value={draft}
        autoFocus
        onFocus={focus}
        onChange={change}
        onCompositionStart={compositionStart}
        onCompositionEnd={compositionEnd}
        onKeyDown={keyDown}
      />
    </Modal>
  )
}
