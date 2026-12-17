/**
 * Three-column shell frame, registered into the built-in 'root' slot (the web
 * shell renders only 'root'). Owns the grid tracks (sidebar | center |
 * rightbar), the drag handles (pointer capture + rAF throttle), the column
 * solve (columns.ts), and the child-slot render decisions: the sidebar slot
 * receives live parameters from that solve. The root-scoped main slot selects
 * the Conversation or a global panel. Each column occupant owns its Session
 * binding and reports the geometry it needs.
 *
 * The right column is a track, not a box: its occupant draws its panel anchored
 * to the frame's right edge at the resolved normal width, and the
 * track only decides whether the centre makes room for it. The occupant reports
 * shown/track/fullscreen through `ctx.layout`; fullscreen keeps the reported
 * track but hides the outer resize handle. Everything arrives through the framework
 * shares — zero cordis or framework imports, zero self-made hooks.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  HostObservable, InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime, PropsStore,
} from '@deepseek-ai/dsh-client-ui-slots/client'
import { CENTER_MIN, clampWidth, computeColumns, RIGHTBAR_DEFAULT_RATIO, RIGHTBAR_MAX_RATIO, RIGHTBAR_MIN, SIDEBAR_AUTO_COLLAPSE, SIDEBAR_COLLAPSED, SIDEBAR_DEFAULT, SIDEBAR_DRAWER_BREAKPOINT, SIDEBAR_OVERLAY } from './columns.ts'
import { DocumentTitle } from './DocumentTitle.tsx'
import type { createLayoutStore } from './stores.ts'
import css from './AppFrame.module.css'

/** Left-edge strip width in px that arms the drawer open gesture (overlay band). */
const EDGE_SWIPE_PX = 40
/** Pointer travel in px below which a touch stays a tap or a scroll, never a drawer gesture. */
const GESTURE_SLOP_PX = 8
/** Drawer-width fraction of the full travel past which a release snaps to the gesture's target. */
const GESTURE_SNAP_RATIO = 0.35

/** One in-flight drawer swipe: a candidate until the slop check engages it. */
interface SidebarGesture {
  /** Pointer that owns the gesture; later pointers are ignored. */
  pointerId: number
  /** Gesture origin for dx/dy deltas. */
  startX: number
  /** Gesture origin for the vertical-dominance check. */
  startY: number
  /** Open gestures start closed at the left edge; close gestures start open anywhere. */
  direction: 'open' | 'close'
  /** True once travel passed the slop horizontally and the pointer was captured. */
  active: boolean
  /** Pending rAF applying the tracked position, or null. */
  frame: number | null
  /** Resolved drawer width at engagement; thresholds and tracking ride it. */
  width: number
}

/** Browser posture and sidebar occupancy supplied by the root registration. */
export interface AppFrameInjected {
  hooks: {
    foldedLandscape: HostObservable<boolean>
    /** Whether a plugin occupies the `sidebar` slot; an unoccupied frame reserves no sidebar column. */
    sidebarOccupied: HostObservable<boolean>
  }
}

/** Full composed props: runtime, child slots, store, locale, and injected posture. */
export type AppFrameProps =
  & PropsRuntime<'root'>
  & PropsRenderSlots<'sidebar' | 'main' | 'rightbar' | 'shell.bottom' | 'shell.overlay' | 'shell.leading'>
  & PropsStore<ReturnType<typeof createLayoutStore>>
  & PropsLocale<'common'>
  & InjectFace<AppFrameInjected>

/**
 * Inert attribute props. React 18 forwards `inert` only as a string, and React 19 treats an empty
 * string as false; a non-empty string sets the attribute under both. Typed `object` because React 18's
 * DOM types omit `inert` and React 19's declare it boolean.
 */
function inertProps(inert: boolean): object {
  return inert ? { inert: 'inert' } : {}
}

/** Center column grid item (session-body building block). */
function CenterColumn(props: { children?: ReactNode; inert: boolean }) {
  return <div className={css.centerCol} {...inertProps(props.inert)}>{props.children}</div>
}

/** Subscribe to the main key without subscribing the column frame to each panel id. */
function MainPanel({ usePanelInfo, renderSlot }: Pick<PropsRuntime<'root'>, 'usePanelInfo'> & PropsRenderSlots<'main'>) {
  const panelId = usePanelInfo(info => info.activePanelId)
  return <div className={css.mainPanel} data-global-panel={panelId !== null || undefined}>
    {renderSlot('main', {}, { entryKey: panelId ?? 'conversation' })}
  </div>
}

/**
 * Right column grid item. Zero-width unless the occupant asked for a track; the
 * occupant's panel is positioned against the column's right edge, which never
 * moves, so it can hang over the centre when there is no track.
 */
function RightbarColumn(props: { children?: ReactNode; inert: boolean }) {
  return <div className={css.rightbarCol} data-rightbar-col {...inertProps(props.inert)}>{props.children}</div>
}

/**
 * One drag handle: pointer capture, rAF-throttled dx reports against the drag-start origin.
 * A press that never leaves its origin reports nothing, so it cannot replace a
 * width preference with the rendered drag base.
 * `side` keys the hover-reveal CSS to the owning column.
 */
function DragHandle(props: { side: 'sidebar' | 'rightbar'; left: number; onStart: () => void; onDrag: (dx: number) => void; onEnd: () => void }) {
  const [dragging, setDragging] = useState(false)
  const origin = useRef(0)
  const latest = useRef(0)
  const moved = useRef(false)
  const frame = useRef<number | null>(null)
  const capture = useRef<{ element: HTMLDivElement; id: number } | null>(null)
  const callbacks = useRef({ onStart: props.onStart, onDrag: props.onDrag, onEnd: props.onEnd })
  callbacks.current = { onStart: props.onStart, onDrag: props.onDrag, onEnd: props.onEnd }

  const endDrag = useCallback(() => {
    const active = capture.current
    if (active === null) return
    capture.current = null
    if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null }
    if (active.element.hasPointerCapture(active.id)) active.element.releasePointerCapture(active.id)
    setDragging(false)
    callbacks.current.onEnd()
  }, [])
  useEffect(() => endDrag, [endDrag])

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || capture.current !== null) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    capture.current = { element: e.currentTarget, id: e.pointerId }
    origin.current = e.clientX
    latest.current = e.clientX
    moved.current = false
    callbacks.current.onStart()
    setDragging(true)
  }, [])
  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (capture.current?.id !== e.pointerId) return
    latest.current = e.clientX
    if (e.clientX !== origin.current) moved.current = true
    if (!moved.current) return
    frame.current ??= requestAnimationFrame(() => {
      frame.current = null
      callbacks.current.onDrag(latest.current - origin.current)
    })
  }, [])
  const onPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (capture.current?.id !== e.pointerId) return
    if (moved.current || e.clientX !== origin.current) callbacks.current.onDrag(e.clientX - origin.current)
    endDrag()
  }, [endDrag])
  const onPointerCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (capture.current?.id === e.pointerId) endDrag()
  }, [endDrag])

  return (
    <div
      className={css.handle}
      style={{ left: props.left }}
      data-side={props.side}
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
    />
  )
}

/** The three-column frame (see module doc). */
export function AppFrame({
  useStore,
  useSessions,
  usePanelInfo,
  useFoldedLandscape,
  useSidebarOccupied,
  actions,
  renderSlot,
  t,
}: AppFrameProps) {
  const layoutInfo = useStore(state => state.layoutInfo)
  const frameRef = useRef<HTMLDivElement | null>(null)
  // The sidebar column element, focused when the drawer presentation opens.
  const sidebarColRef = useRef<HTMLDivElement | null>(null)
  // The control that held focus when the drawer opened (the drawer focus effect).
  const drawerReturnFocus = useRef<HTMLElement | null>(null)
  // Whether the drawer focus effect has an open presentation to restore from.
  const drawerFocusWasOpen = useRef(false)
  const viewport = layoutInfo.viewportWidth
  const foldedLandscape = useFoldedLandscape(matches => matches)
  const sidebarOccupied = useSidebarOccupied(occupied => occupied)

  // Track the frame's own box (not the window): rAF-throttled ResizeObserver.
  useLayoutEffect(() => {
    const el = frameRef.current
    /* v8 ignore next -- the ref is always attached by effect time: the frame div renders unconditionally. */
    if (el === null) return
    let raf: number | null = null
    let disposed = false
    const measure = () => {
      const width = el.getBoundingClientRect().width
      if (width > 0) actions.setViewportWidth(width)
    }
    measure()
    const observer = new ResizeObserver(() => {
      if (disposed) return
      raf ??= requestAnimationFrame(() => {
        raf = null
        measure()
      })
    })
    observer.observe(el)
    return () => {
      disposed = true
      observer.disconnect()
      if (raf !== null) cancelAnimationFrame(raf)
    }
  }, [actions])

  const narrow = viewport < SIDEBAR_AUTO_COLLAPSE
  const windowsTitlebar = document.documentElement.hasAttribute('data-windows-titlebar')
  // The handset band: below it the closed rail is replaced by the sidebar's
  // floating brand button, so the frame marks itself for the content packages
  // that align to the composer's clearance-wide column.
  const overlay = viewport < SIDEBAR_OVERLAY && !windowsTitlebar
  const drawer = sidebarOccupied && viewport < SIDEBAR_DRAWER_BREAKPOINT && !windowsTitlebar
  const centeredSidebar = foldedLandscape && viewport >= SIDEBAR_DRAWER_BREAKPOINT
  const sidebarCollapsed = !sidebarOccupied || (narrow ? !layoutInfo.narrowExpanded : layoutInfo.sidebar === 0)
  const drawerOpen = drawer && !sidebarCollapsed
  // Entering drawer mode from a collapsed rail hides the backing immediately.
  const [sidebarTransition, setSidebarTransition] = useState({ drawer, collapsed: sidebarCollapsed, instant: true })
  if (sidebarTransition.drawer !== drawer || sidebarTransition.collapsed !== sidebarCollapsed) {
    setSidebarTransition({ drawer, collapsed: sidebarCollapsed, instant: drawer && sidebarCollapsed && sidebarTransition.collapsed })
  }
  const sidebarPreference = sidebarCollapsed
    ? 0
    : layoutInfo.sidebar === 0 ? SIDEBAR_DEFAULT : layoutInfo.sidebar
  const rightbarPreference = layoutInfo.rightbar ?? viewport * RIGHTBAR_DEFAULT_RATIO
  // Desktop reopen controls occupy the frame's shell.leading seat (macOS) or
  // the Windows caption row; neither platform keeps an icon rail.
  const darwin = document.documentElement.dataset.platform === 'darwin'
  const collapsedWidth = !sidebarOccupied || drawer || darwin || windowsTitlebar ? 0 : SIDEBAR_COLLAPSED
  // Opening on a narrow frame collapses the left sidebar. Eligibility must
  // include that space before the occupant's first shown report arrives.
  const normal = computeColumns(
    viewport, !layoutInfo.rightbarShown && narrow ? 0 : sidebarPreference, rightbarPreference, collapsedWidth, centeredSidebar,
  )
  const cols = computeColumns(
    viewport, drawer ? 0 : sidebarPreference, layoutInfo.rightbarTrack ? rightbarPreference : 0, collapsedWidth, centeredSidebar,
  )
  const colsRef = useRef(cols)
  colsRef.current = cols
  const rightbarWidth = useRef(normal.rightbar)
  rightbarWidth.current = normal.rightbar

  // The drag base is the rendered width captured at drag start (grabbing a
  // concession-clamped panel must not jump back to the stored preference);
  // it stays frozen for the whole gesture so dx deltas do not compound.
  const sidebarBase = useRef(0)
  const rightbarBase = useRef(0)
  // Track-level transitions pause for the whole gesture: eased tracks would
  // detach the column edge from the pointer (AppFrame.module.css).
  const [dragging, setDragging] = useState(false)
  // Track easing is scoped to discrete open/close and fold changes: data-animating
  // goes up when the sidebar presentation or the rightbar track flips and comes down
  // at transition end (timeout as the reduced-motion/covered-frame fallback).
  // Steady-state viewport updates stay instant (AppFrame.module.css), and so
  // does a toggle arriving together with a viewport change — that is the
  // responsive auto-collapse firing mid window-resize, where easing would
  // chase the live window edge. The counter restarts the settle window when a
  // re-toggle interrupts a running transition.
  const [animating, setAnimating] = useState(0)
  const trackToggle = `${sidebarCollapsed}:${layoutInfo.rightbarTrack}:${centeredSidebar}`
  const previousToggle = useRef(trackToggle)
  const previousViewport = useRef(viewport)
  // Arm the transition before child layout effects measure the new column widths.
  const animateTracks = previousViewport.current === viewport && (animating > 0 || previousToggle.current !== trackToggle)
  useLayoutEffect(() => {
    const viewportChanged = previousViewport.current !== viewport
    previousViewport.current = viewport
    if (viewportChanged) {
      previousToggle.current = trackToggle
      setAnimating(0)
      return
    }
    if (previousToggle.current === trackToggle) return
    previousToggle.current = trackToggle
    setAnimating(token => token + 1)
  }, [trackToggle, viewport])
  useEffect(() => {
    if (animating === 0) return
    const frame = frameRef.current
    /* v8 ignore next -- the ref is always attached by effect time: the frame div renders unconditionally. */
    if (frame === null) return
    const settle = () => { setAnimating(0) }
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === frame && event.propertyName === 'grid-template-columns') settle()
    }
    frame.addEventListener('transitionend', onTransitionEnd)
    const timer = setTimeout(settle, 600)
    return () => {
      frame.removeEventListener('transitionend', onTransitionEnd)
      clearTimeout(timer)
    }
  }, [animating])
  const onDragEnd = useCallback(() => { setDragging(false) }, [])
  const onSidebarStart = useCallback(() => { sidebarBase.current = colsRef.current.sidebar; setDragging(true) }, [])
  const onSidebarDrag = useCallback((dx: number) => {
    actions.setSidebar(sidebarBase.current + dx)
  }, [actions])
  const onRightbarStart = useCallback(() => { rightbarBase.current = rightbarWidth.current; setDragging(true) }, [])
  const onRightbarDrag = useCallback((dx: number) => {
    actions.setRightbar(rightbarBase.current - dx)
  }, [actions])

  // Capture the control the drawer returns to on the render that opens it:
  // the opening commit inerts the covered columns and moves focus away before
  // an effect could read it. A reopen inside a still-open drawer keeps the
  // capture its open started with.
  const [drawerWasOpen, setDrawerWasOpen] = useState(drawerOpen)
  if (drawerWasOpen !== drawerOpen) {
    if (drawerOpen && drawerReturnFocus.current === null) {
      const active = document.activeElement
      drawerReturnFocus.current = active instanceof HTMLElement ? active : null
    }
    setDrawerWasOpen(drawerOpen)
  }
  // Drawer focus ownership: the column takes focus while the drawer is open,
  // and closing hands it back to the control captured at the opening render.
  useLayoutEffect(() => {
    if (drawerOpen) {
      drawerFocusWasOpen.current = true
      const column = sidebarColRef.current
      /* v8 ignore next -- the sidebar column renders unconditionally. */
      if (column === null) return
      column.focus()
      return
    }
    if (!drawerFocusWasOpen.current) return
    drawerFocusWasOpen.current = false
    const target = drawerReturnFocus.current
    drawerReturnFocus.current = null
    if (target?.isConnected) { target.focus(); return }
    // The handset opener unmounts with its drawer; the replacement button is
    // the closest remaining control that opens the same presentation.
    frameRef.current?.ownerDocument.querySelector<HTMLElement>('[data-sidebar-fab-opener]')?.focus()
  }, [drawerOpen])
  // The drawer is the lowest-priority Escape owner: every surface above it
  // consumes the key when it closes itself, so this toggles only on an
  // unconsumed Escape.
  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (event.defaultPrevented) return
      actions.toggleSidebar()
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [drawerOpen, actions])

  // Drawer edge swipe (overlay band, touch pointers only): a right swipe from
  // the frame's left edge opens the drawer under the pointer, and a left swipe
  // while it is open closes it. A mouse drag keeps its text-selection meaning
  // and never arms the gesture. The tracked position drives the column and
  // scrim through inline styles while the store flips only at engagement and
  // release, so a re-render never fights the gesture's own writes.
  const scrimRef = useRef<HTMLDivElement | null>(null)
  const gestureRef = useRef<SidebarGesture | null>(null)
  const gestureX = useRef(0)
  // The pointer handlers read the latest committed render through this mirror:
  // moves between renders must see the post-toggle drawer state and width.
  const drawerWidth = Math.min(layoutInfo.sidebar || SIDEBAR_DEFAULT, Math.max(0, viewport - 48))
  const gestureEnv = useRef({ drawer, drawerOpen, drawerWidth })
  gestureEnv.current = { drawer, drawerOpen, drawerWidth }
  const applyGesture = useCallback(() => {
    const g = gestureRef.current
    /* v8 ignore next -- a queued frame is canceled when the gesture ends, so the callback only runs while a gesture is active. */
    if (g === null || !g.active) return
    const col = sidebarColRef.current
    /* v8 ignore next -- the sidebar column renders unconditionally. */
    if (col === null) return
    // The scrim guard fires when the drawer closed mid-gesture (an unconsumed
    // Escape): its element is gone and there is nothing left to track.
    const scrim = scrimRef.current
    if (scrim === null) return
    const dx = gestureX.current - g.startX
    if (g.direction === 'open') {
      // The drawer follows from its hidden offset; the scrim fades in with travel.
      col.style.transform = `translateX(${Math.min(0, dx - g.width)}px)`
      scrim.style.opacity = String(Math.min(1, Math.max(0, dx / g.width)))
    } else {
      col.style.transform = `translateX(${Math.min(0, dx)}px)`
      scrim.style.opacity = String(Math.min(1, Math.max(0, 1 + dx / g.width)))
    }
  }, [])
  const clearGestureWrites = useCallback(() => {
    const col = sidebarColRef.current
    /* v8 ignore next -- the sidebar column renders unconditionally. */
    if (col !== null) col.style.transform = ''
    const scrim = scrimRef.current
    if (scrim !== null) scrim.style.opacity = ''
  }, [])
  const endGesture = useCallback((pointerId: number, clientX: number, commit: boolean) => {
    const g = gestureRef.current
    if (g === null || g.pointerId !== pointerId) return
    gestureRef.current = null
    if (g.frame !== null) cancelAnimationFrame(g.frame)
    const frame = frameRef.current
    /* v8 ignore next -- the handlers only fire while the frame div is mounted. */
    if (frame === null) return
    if (frame.hasPointerCapture(pointerId)) frame.releasePointerCapture(pointerId)
    frame.removeAttribute('data-sidebar-gesture')
    if (!g.active) return
    // Settle on the side the travel vote chose, comparing against live state so
    // an external close mid-gesture (Escape) is not toggled back open.
    const travel = Math.min(1, Math.max(0, (g.direction === 'open' ? clientX - g.startX : g.startX - clientX) / g.width))
    const wantOpen = g.direction === 'open' ? commit && travel > GESTURE_SNAP_RATIO : !(commit && travel > GESTURE_SNAP_RATIO)
    if (wantOpen === gestureEnv.current.drawerOpen) {
      // Staying on the gesture's own side: the base transition animates the
      // snap back to the natural position from wherever the finger left it.
      clearGestureWrites()
      return
    }
    actions.toggleSidebar()
    // The closing/opening styles land with the toggle's commit; only then may
    // the tracked inline position go, so the slide starts where the finger
    // left it.
    requestAnimationFrame(() => { clearGestureWrites() })
  }, [actions, clearGestureWrites])
  const onGestureDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const env = gestureEnv.current
    if (!env.drawer || e.button !== 0 || e.pointerType !== 'touch' || gestureRef.current !== null) return
    const frame = frameRef.current
    /* v8 ignore next -- the handlers only fire while the frame div is mounted. */
    if (frame === null) return
    // Closed: only the left-edge strip arms a swipe. Open: anywhere — the
    // drawer's content and the scrim both close on a left swipe.
    if (!env.drawerOpen && e.clientX - frame.getBoundingClientRect().left > EDGE_SWIPE_PX) return
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      direction: env.drawerOpen ? 'close' : 'open',
      active: false,
      frame: null,
      width: env.drawerWidth,
    }
    gestureX.current = e.clientX
  }, [])
  const onGestureMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current
    if (g === null || g.pointerId !== e.pointerId) return
    gestureX.current = e.clientX
    if (!g.active) {
      const dx = e.clientX - g.startX
      const dy = e.clientY - g.startY
      // Vertical-dominant travel belongs to nested scrollers: release the
      // candidate so the touch keeps scrolling.
      if (Math.abs(dy) > GESTURE_SLOP_PX && Math.abs(dy) > Math.abs(dx)) {
        gestureRef.current = null
        return
      }
      const engaged = g.direction === 'open' ? dx > GESTURE_SLOP_PX : dx < -GESTURE_SLOP_PX
      if (!engaged) return
      g.active = true
      e.currentTarget.setPointerCapture(e.pointerId)
      e.currentTarget.setAttribute('data-sidebar-gesture', '')
      // An open gesture mounts the drawer now so the next animation frame can
      // track it from its hidden offset; a close gesture settles at release.
      if (g.direction === 'open') actions.toggleSidebar()
    }
    g.frame ??= requestAnimationFrame(() => {
      g.frame = null
      applyGesture()
    })
  }, [actions, applyGesture])
  const onGestureUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    endGesture(e.pointerId, e.clientX, true)
  }, [endGesture])
  const onGestureCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    endGesture(e.pointerId, e.clientX, false)
  }, [endGesture])
  // Drop a queued gesture frame on unmount; the inline styles die with the DOM.
  useEffect(() => () => {
    const g = gestureRef.current
    if (g !== null && g.frame !== null) cancelAnimationFrame(g.frame)
  }, [])

  const productTitle = process.env.DSH_CLIENT_TITLE ?? t('brand.localBuild')
  // The rendered template lets the grid solve the squeeze natively: the centre
  // declares its protected minimum and the right column bids up to the clamped
  // preference, so a window resize lands in the same layout pass as the frame
  // edge. The JS solve lags the viewport by a ResizeObserver + rAF frame; when
  // it priced the squeeze itself, the centre column absorbed each width change
  // whole and was corrected two frames later — visible jitter. cols keeps only
  // the discrete decisions (track present, collapse state) and the drag base.
  const rightbarMax = cols.rightbar === 0 ? 0 : clampWidth(rightbarPreference, RIGHTBAR_MIN, viewport * RIGHTBAR_MAX_RATIO)
  const sidebarWidth = drawer ? drawerWidth : cols.sidebar
  const sidebarAnimating = animateTracks && !dragging
  const sidebar = useMemo(() => renderSlot('sidebar', {
    collapsed: sidebarCollapsed,
    width: sidebarWidth,
    fab: overlay,
    drawer,
    animating: sidebarAnimating,
  }), [renderSlot, sidebarCollapsed, sidebarWidth, overlay, drawer, sidebarAnimating])
  const main = useMemo(() => (
    <MainPanel usePanelInfo={usePanelInfo} renderSlot={renderSlot} />
  ), [usePanelInfo, renderSlot])
  const overlays = useMemo(() => renderSlot('shell.overlay', {}), [renderSlot])
  // The leading seat serves drawers and fully hidden macOS sidebars.
  // Windows native captions keep their controls in the caption row instead.
  // AppFrame.module.css reserves clearance for the seat's rendered controls.
  const leading = useMemo(() => renderSlot('shell.leading', {}), [renderSlot])
  const leadingMounted = drawer || darwin && sidebarCollapsed

  return (
    <div
      ref={frameRef}
      className={css.frame}
      style={{
        ...(windowsTitlebar
          ? { '--dsh-windows-sidebar-width': `${cols.sidebar}px` } : {}),
        gridTemplateColumns:
          `${cols.sidebar}px minmax(${cols.rightbar === 0 ? 0 : CENTER_MIN}px, 1fr) minmax(0px, ${rightbarMax}px)`,
      }}
      data-sidebar-collapsed={sidebarCollapsed || undefined}
      data-sidebar-fab={overlay || undefined}
      data-sidebar-drawer={drawer || undefined}
      data-sidebar-instant={drawer && sidebarCollapsed && sidebarTransition.instant || undefined}
      data-rightbar-collapsed={cols.rightbar === 0 || undefined}
      data-rightbar-fullscreen={layoutInfo.rightbarFullscreen || undefined}
      data-rightbar-instant={layoutInfo.rightbarInstant || undefined}
      data-dragging={dragging || undefined}
      data-animating={animateTracks || undefined}
      onPointerDown={onGestureDown}
      onPointerMove={onGestureMove}
      onPointerUp={onGestureUp}
      onPointerCancel={onGestureCancel}
      onLostPointerCapture={onGestureCancel}
    >
      <DocumentTitle
        productTitle={productTitle}
        useSessions={useSessions}
        usePanelInfo={usePanelInfo}
      />
      {drawer && <div ref={scrimRef} className={css.drawerMask} data-sidebar-mask aria-hidden="true"
        onClick={drawerOpen ? () => { actions.toggleSidebar() } : undefined} />}
      <div ref={sidebarColRef} className={css.sidebarCol}
        tabIndex={drawer ? -1 : undefined}
        style={drawer ? { width: sidebarWidth } : undefined}
        {...inertProps(drawer && sidebarCollapsed)}>
        {sidebar}
      </div>
      <>
        <CenterColumn inert={drawerOpen}>{main}</CenterColumn>
        <RightbarColumn inert={drawerOpen}>
          {renderSlot('rightbar', { width: normal.rightbar, viewportWidth: viewport, canShow: normal.rightbar > 0 })}
        </RightbarColumn>
      </>
      <div className={css.bottomRow} data-shell-bottom {...inertProps(drawerOpen)}>
        {renderSlot('shell.bottom', {})}
      </div>
      <div className={css.overlayLayer} data-shell-overlay>
        {overlays}
      </div>
      {leadingMounted && (
        <div className={css.leadingSeat} data-shell-leading {...inertProps(drawerOpen)}>
          {leading}
        </div>
      )}
      {/* The collapsed rail is fixed-width: no resize handle while closed. */}
      {!drawer && !centeredSidebar && !sidebarCollapsed && <DragHandle side="sidebar" left={cols.sidebar} onStart={onSidebarStart} onDrag={onSidebarDrag} onEnd={onDragEnd} />}
      {layoutInfo.rightbarShown && !layoutInfo.rightbarFullscreen && normal.rightbar > 0 && (
        <DragHandle side="rightbar" left={viewport - normal.rightbar} onStart={onRightbarStart} onDrag={onRightbarDrag} onEnd={onDragEnd} />
      )}
    </div>
  )
}
