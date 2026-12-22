// @vitest-environment jsdom
/** Frame interactions with a real store and explicitly driven browser measurements. */
import type { GlobalStandardProps, RenderOpts } from '@deepseek-ai/dsh-client-ui-slots/client'
import { allowAllAccess, contextMenuHook, bindSnapshotSelector, responsiveHooks, themeHooks } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { AppFrame } from '../src/client/AppFrame.tsx'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import type { MainPanelId, RightbarOwnerProps, SidebarOwnerProps } from '../src/client/index.ts'
import { createLayoutStore } from '../src/client/stores.ts'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined })) as GlobalStandardProps['useResource']
let foldedLandscape: SnapshotStore<boolean>
let sidebarOccupied: SnapshotStore<boolean>
let selectedSession: SessionId | undefined
let selectedSessionTitle: string | undefined
let workspacesReady = true
type AttentionSnapshot = Parameters<Parameters<AppFrameProps['useSessionStatus']>[0]>[0]
const noAttention: AttentionSnapshot = new Map()
const useSessionStatus: AppFrameProps['useSessionStatus'] = selector => selector(noAttention)

let observers: ResizeObserverStub[]
class ResizeObserverStub {
  disconnected = false
  constructor(private callback: ResizeObserverCallback) { observers.push(this) }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void { this.disconnected = true }
  fire(): void { this.callback([], this) }
}

let frameWidth: number
let animationFrames: Map<number, FrameRequestCallback>
let nextFrame: number
let originalTitle: string
const restoreProperties: (() => void)[] = []

function replaceProperty<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): void {
  const descriptor = Object.getOwnPropertyDescriptor(target, key)
  restoreProperties.push(() => {
    if (descriptor === undefined) Reflect.deleteProperty(target, key)
    else Object.defineProperty(target, key, descriptor)
  })
  Object.defineProperty(target, key, { configurable: true, writable: true, value })
}

/** Flush one browser frame without depending on the worker's timer cadence. */
function flushFrames(): void {
  for (const [id, callback] of [...animationFrames]) {
    if (!animationFrames.delete(id)) continue
    callback(0)
  }
}

function resize(width: number): void {
  frameWidth = width
  act(() => {
    for (const observer of observers) if (!observer.disconnected) observer.fire()
    flushFrames()
  })
}

function mountFrame(windowWidth = frameWidth) {
  vi.stubGlobal('innerWidth', windowWidth)
  const instance = createLayoutStore().create()
  const slotCalls: { key: string; props: object; options: RenderOpts | undefined }[] = []
  const renderSlot: AppFrameProps['renderSlot'] = (key, owner, options) => {
    slotCalls.push({ key, props: owner, options })
    return (
      <div data-testid={`${key}-content`} data-entry-key={options?.entryKey}>
        {/* A page control the drawer covers and returns focus to. */}
        {key === 'main' && <button type="button" data-testid="page-control" />}
      </div>
    )
  }
  const useSessions: AppFrameProps['useSessions'] = sel => sel({
    ids: selectedSession === undefined ? [] : [selectedSession],
    byId: selectedSession === undefined ? {} : {
      [selectedSession]: {
        id: selectedSession, displayTitle: 'Test', running: false, retainedBy: { mainView: 1 }, blank: false, updatedAt: 1,
        ...(selectedSessionTitle === undefined ? {} : { title: selectedSessionTitle }),
      },
    },
    phase: 'ready',
    projectionsBySession: {},
  })
  const workspaceState: WorkspaceSnapshot = {
    items: [], archivedSessionIds: [], archivedSessionAts: {}, pinnedSessionIds: [], sessionFlags: {}, state: 'idle', phase: 'ready', error: null,
    ...(workspacesReady ? {} : { state: 'loading' as const, phase: 'pending' as const }),
  }
  const useStore = bindSnapshotSelector(instance)
  const usePanelInfo = bindSnapshotSelector({
    getSnapshot: () => instance.getSnapshot().panelInfo,
    subscribe: listener => instance.subscribe(listener),
  })
  const element = () => (
    <AppFrame
      {...allowAllAccess}
      {...responsiveHooks()} {...themeHooks()}
      useContextMenu={contextMenuHook()}
      useFoldedLandscape={bindSnapshotSelector(foldedLandscape)}
      useSidebarOccupied={bindSnapshotSelector(sidebarOccupied)}
      useStore={useStore}
      actions={instance.actions}
      renderSlot={renderSlot}
      useSessions={useSessions}
      usePanelInfo={usePanelInfo}
      useSessionStatus={useSessionStatus}
      useSessionRetainInfo={() => undefined}
      useResource={useResource}
      useWorkspaces={sel => sel(workspaceState)}
      t={key => key === 'brand.localBuild' ? 'DSH Local Build' : key}
    />
  )
  const utils = render(element())
  const frame = utils.container.firstElementChild as HTMLElement
  return {
    ...utils, instance, frame, slotCalls,
    rerenderFrame: () => { utils.rerender(element()) },
    rightOwner: () => slotCalls.findLast(c => c.key === 'rightbar')!.props as RightbarOwnerProps,
    sidebarOwner: () => slotCalls.findLast(c => c.key === 'sidebar')!.props as SidebarOwnerProps,
  }
}

/* The template delegates the squeeze to the grid (jsdom does no layout, so
   specs read the specified tracks): [sidebar px, rightbar growth limit].
   The centre's protected minimum must accompany an open right track. */
function tracks(frame: HTMLElement): number[] {
  const match = /^([\d.]+)px minmax\((0|400)px, 1fr\) minmax\(0px, ([\d.]+)px\)$/.exec(frame.style.gridTemplateColumns)
  if (match === null) throw new Error(`unexpected template: ${frame.style.gridTemplateColumns}`)
  const rightbar = Number(match[3])
  if ((match[2] === '400') !== (rightbar > 0)) throw new Error(`centre minimum out of step: ${frame.style.gridTemplateColumns}`)
  return [Number(match[1]), rightbar]
}

function handleFor(frame: HTMLElement, side: 'sidebar' | 'rightbar'): HTMLElement {
  const handle = frame.querySelector<HTMLElement>(`[data-side="${side}"]`)
  if (handle === null) throw new Error(`missing ${side} resize handle`)
  return handle
}

function pointer(handle: Element, type: string, clientX: number, pointerId = 1, button = 0): void {
  act(() => { handle.dispatchEvent(new PointerEvent(type, { pointerId, clientX, button, bubbles: true })) })
}

function drag(handle: Element, fromX: number, toX: number): void {
  pointer(handle, 'pointerdown', fromX)
  pointer(handle, 'pointermove', toX)
  act(flushFrames)
  pointer(handle, 'pointerup', toX)
}

function swipe(frame: Element, type: string, clientX: number, clientY = 0, pointerId = 1, button = 0, pointerType = 'touch'): void {
  act(() => { frame.dispatchEvent(new PointerEvent(type, { pointerId, clientX, clientY, button, pointerType, bubbles: true })) })
}

beforeEach(() => {
  foldedLandscape = createSnapshotStore(false)
  sidebarOccupied = createSnapshotStore(true)
  originalTitle = document.title
  frameWidth = 1920
  selectedSession = 's-test' as SessionId
  selectedSessionTitle = undefined
  workspacesReady = true
  observers = []
  animationFrames = new Map()
  nextFrame = 1
  vi.stubEnv('DSH_CLIENT_TITLE', undefined)
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextFrame++
    animationFrames.set(id, callback)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { animationFrames.delete(id) })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    width: frameWidth, height: 1080, top: 0, left: 0, right: frameWidth, bottom: 1080,
    x: 0, y: 0, toJSON: () => ({}),
  }))
  // jsdom has no pointer capture. Each element retains the actual pointer id,
  // and teardown restores absent methods as well as existing descriptors.
  const captured = new WeakMap<Element, number>()
  replaceProperty(Element.prototype, 'setPointerCapture', function (this: Element, id: number) { captured.set(this, id) })
  replaceProperty(Element.prototype, 'releasePointerCapture', function (this: Element) { captured.delete(this) })
  replaceProperty(Element.prototype, 'hasPointerCapture', function (this: Element, id: number) { return captured.get(this) === id })
})

afterEach(() => {
  try {
    cleanup()
  } finally {
    delete document.documentElement.dataset.platform
    for (const restore of restoreProperties.splice(0).reverse()) restore()
    document.title = originalTitle
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

describe('AppFrame', () => {
  it('gives the centre the full width while no plugin occupies the sidebar', () => {
    sidebarOccupied.set(false)
    const { frame, sidebarOwner } = mountFrame()
    expect(tracks(frame)).toEqual([0, 0])
    expect(frame.querySelector('[data-side="sidebar"]')).toBeNull()
    expect(sidebarOwner()).toMatchObject({ collapsed: true, drawer: false })
    resize(600)
    expect(tracks(frame)).toEqual([0, 0])
    expect(frame.hasAttribute('data-sidebar-drawer')).toBe(false)
    expect(frame.querySelector('[data-shell-leading]')).toBeNull()
    act(() => { sidebarOccupied.set(true) })
    resize(1920)
    expect(tracks(frame)[0]).toBeGreaterThan(0)
  })

  it('localizes the product title without a configured build title', () => {
    mountFrame()
    expect(document.title).toBe('DSH Local Build')
  })

  it('follows the selected durable Session title', () => {
    vi.stubEnv('DSH_CLIENT_TITLE', 'Product')
    selectedSessionTitle = 'First'
    const { rerenderFrame } = mountFrame()
    expect(document.title).toBe('First — Product')
    selectedSessionTitle = 'Revised'
    rerenderFrame()
    expect(document.title).toBe('Revised — Product')
    selectedSession = undefined
    rerenderFrame()
    expect(document.title).toBe('Product')
  })

  it('renders owner props for the default sidebar and prospective right panel', () => {
    const { frame, rightOwner, sidebarOwner, slotCalls } = mountFrame()
    expect(tracks(frame)).toEqual([280, 0])
    expect(sidebarOwner()).toEqual({ collapsed: false, width: 280, fab: false, drawer: false, animating: false })
    expect(rightOwner()).toEqual({ width: 864, viewportWidth: 1920, canShow: true })
    expect(slotCalls.find(c => c.key === 'main')).toEqual({ key: 'main', props: {}, options: { entryKey: 'conversation' } })
  })

  it('hands the overlay band to the sidebar and marks the frame below 768px', () => {
    // Below the overlay breakpoint the closed rail owns no track: the occupant
    // renders the floating brand button instead, and the frame carries the
    // attribute the content packages key their handset rules on.
    frameWidth = 700
    const { frame, sidebarOwner } = mountFrame()
    expect(sidebarOwner()).toMatchObject({ collapsed: true, width: 280, fab: true })
    expect(tracks(frame)).toEqual([0, 0])
    expect(frame.getAttribute('data-sidebar-fab')).toBe('true')
    expect(frame.getAttribute('data-sidebar-collapsed')).toBe('true')
  })

  it('renders the column and bottom outlets without a current Session', () => {
    selectedSession = undefined
    const { frame, getByTestId } = mountFrame()
    expect(getByTestId('main-content').getAttribute('data-entry-key')).toBe('conversation')
    expect(getByTestId('sidebar-content')).toBeTruthy()
    expect(getByTestId('rightbar-content')).toBeTruthy()
    expect(getByTestId('shell.bottom-content').parentElement?.hasAttribute('data-shell-bottom')).toBe(true)
    expect(tracks(frame)).toEqual([280, 0])
  })

  it('renders both occupants before workspace baselines settle', () => {
    workspacesReady = false
    const { getByTestId } = mountFrame()
    expect(getByTestId('main-content').getAttribute('data-entry-key')).toBe('conversation')
    expect(getByTestId('rightbar-content')).toBeTruthy()
  })

  it.each([1920, 390])('keeps Windows caption controls mounted at %ipx with a zero-width collapsed column', (width) => {
    document.documentElement.setAttribute('data-windows-titlebar', '')
    try {
      const { frame, instance, sidebarOwner, getByTestId, queryByTestId } = mountFrame()
      if (width < 1024) resize(width)
      else act(() => { instance.actions.toggleSidebar() })
      expect(tracks(frame)[0]).toBe(0)
      expect(sidebarOwner()).toMatchObject({ collapsed: true, width: 0, drawer: false, fab: false })
      expect(getByTestId('sidebar-content')).toBeTruthy()
      expect(getByTestId('sidebar-content').closest('[inert]')).toBeNull()
      // The caption row keeps the reopen controls; the darwin-only
      // shell.leading seat must not mount a duplicate set.
      expect(queryByTestId('shell.leading-content')).toBeNull()
    } finally {
      document.documentElement.removeAttribute('data-windows-titlebar')
    }
  })

  it('keeps the closed sidebar mounted at its 56px rail without a handle', () => {
    const { frame, instance, sidebarOwner, getByTestId, queryByTestId } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([56, 0])
    expect(sidebarOwner()).toEqual({ collapsed: true, width: 56, fab: false, drawer: false, animating: true })
    expect(getByTestId('sidebar-content')).toBeTruthy()
    expect(frame.querySelector('[data-side="sidebar"]')).toBeNull()
    // The rail keeps the window chrome housed: no shell.leading seat.
    expect(queryByTestId('shell.leading-content')).toBeNull()
    expect(frame.querySelector('[data-shell-leading-band]')).toBeNull()
  })

  it('mounts the shell.leading seat only while the darwin collapse hides the column', () => {
    document.documentElement.dataset.platform = 'darwin'
    const { frame, instance, sidebarOwner, queryByTestId } = mountFrame()
    // The frame declares no window drag of its own: every chrome row owns its
    // run (ui-sidebar, ui-dockkit, ui-conversation, ui-plugin-manager).
    expect(frame.querySelector('[data-shell-leading-band]')).toBeNull()
    expect(queryByTestId('shell.leading-content')).toBeNull()
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([0, 0])
    expect(sidebarOwner()).toEqual({ collapsed: true, width: 0, fab: false, drawer: false, animating: true })
    expect(frame.querySelector('[data-shell-leading]')).not.toBeNull()
    expect(queryByTestId('shell.leading-content')).toBeTruthy()
    act(() => { instance.actions.toggleSidebar() })
    expect(queryByTestId('shell.leading-content')).toBeNull()
  })

  it('switches only the keyed main outlet when the active panel changes', () => {
    selectedSessionTitle = 'Session title'
    const { instance, frame, slotCalls, getByTestId } = mountFrame()
    const sessionId = selectedSession
    const layoutInfo = instance.getSnapshot().layoutInfo
    for (const panelId of ['panel-a' as MainPanelId, 'panel-b' as MainPanelId, null]) {
      slotCalls.length = 0
      act(() => { instance.actions.selectPanel(panelId) })
      expect(slotCalls).toEqual([{ key: 'main', props: {}, options: { entryKey: panelId ?? 'conversation' } }])
      expect(getByTestId('main-content').getAttribute('data-entry-key')).toBe(panelId ?? 'conversation')
      expect(instance.getSnapshot().panelInfo).toEqual({ activePanelId: panelId })
      expect(instance.getSnapshot().layoutInfo).toBe(layoutInfo)
      expect(tracks(frame)).toEqual([280, 0])
      expect(selectedSession).toBe(sessionId)
      expect(document.title).toBe(panelId === null ? 'Session title — DSH Local Build' : 'DSH Local Build')
    }
  })
})

describe('AppFrame drawer', () => {
  it('renders the expanded sidebar as a drawer with a scrim below the overlay breakpoint', () => {
    frameWidth = 390
    const { frame, instance, sidebarOwner } = mountFrame()
    // The closed sidebar owns no track below the breakpoint: the floating
    // brand button (fab) replaces the rail, and the frame carries the
    // cross-package attribute the content packages key their handset rules on.
    expect(tracks(frame)).toEqual([0, 0])
    expect(sidebarOwner()).toEqual({ collapsed: true, width: 280, fab: true, drawer: true, animating: false })
    expect(frame.dataset.sidebarFab).toBe('true')
    expect(frame.hasAttribute('data-sidebar-drawer')).toBe(true)
    const mask = frame.querySelector('[data-sidebar-mask]')
    expect(mask).not.toBeNull()
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([0, 0])
    expect(sidebarOwner()).toEqual({ collapsed: false, width: 280, fab: true, drawer: true, animating: true })
    expect(frame.querySelector('[data-side="sidebar"]')).toBeNull()
    // The handset band leaves Enter alone; Escape closes the open drawer.
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })) })
    expect(instance.getSnapshot().layoutInfo.narrowExpanded).toBe(true)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(instance.getSnapshot().layoutInfo.narrowExpanded).toBe(false)
    expect(sidebarOwner().collapsed).toBe(true)
    // A desktop-dragged preference (up to the 420px maximum) stays stored into
    // the handset band; the drawer caps the rendered width at the viewport.
    act(() => { instance.actions.setSidebar(420) })
    act(() => { instance.actions.toggleSidebar() })
    expect(sidebarOwner().width).toBeLessThanOrEqual(390)
    expect(frame.querySelector('[data-sidebar-mask]')).toBe(mask)
  })

  it('ignores an Escape a higher surface already consumed', () => {
    frameWidth = 390
    const { instance, sidebarOwner } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    expect(sidebarOwner().collapsed).toBe(false)
    // A surface above the drawer closes itself on Escape and consumes the key;
    // the drawer is the lowest-priority owner and must stay open.
    const consumer = (event: KeyboardEvent) => { event.preventDefault() }
    document.addEventListener('keydown', consumer)
    try {
      const consumed = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      act(() => { document.body.dispatchEvent(consumed) })
      expect(consumed.defaultPrevented).toBe(true)
    } finally {
      document.removeEventListener('keydown', consumer)
    }
    expect(sidebarOwner().collapsed).toBe(false)
    expect(instance.getSnapshot().layoutInfo.narrowExpanded).toBe(true)
    // An unconsumed Escape still closes it.
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })) })
    expect(instance.getSnapshot().layoutInfo.narrowExpanded).toBe(false)
    expect(sidebarOwner().collapsed).toBe(true)
  })

  it('keeps the drawer floating above an open right panel', () => {
    frameWidth = 390
    const { frame, instance, rightOwner, sidebarOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false) })
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.hasAttribute('data-sidebar-drawer')).toBe(true)
    expect(sidebarOwner()).toMatchObject({ collapsed: false, width: 280, fab: true })
    expect(rightOwner().canShow).toBe(false)
    expect(frame.querySelector('[data-sidebar-mask]')).toBeTruthy()
  })

  it('keeps the squeeze rendering between the overlay and auto-collapse breakpoints', () => {
    frameWidth = 800
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([280, 0])
    expect(frame.hasAttribute('data-sidebar-drawer')).toBe(false)
    expect(frame.querySelector('[data-sidebar-mask]')).toBeNull()
    expect(handleFor(frame, 'sidebar').style.left).toBe('280px')
  })
})

describe('AppFrame drawer focus ownership', () => {
  // The drawer covers these three grid columns; each slot stub is its only child.
  const covered = (frame: HTMLElement): HTMLElement[] => [
    frame.querySelector<HTMLElement>('[data-testid="main-content"]')!.parentElement!.parentElement!,
    frame.querySelector<HTMLElement>('[data-testid="rightbar-content"]')!.parentElement!,
    frame.querySelector<HTMLElement>('[data-shell-bottom]')!,
  ]
  const inertState = (frame: HTMLElement): boolean[] =>
    covered(frame).map(column => column.hasAttribute('inert'))

  it('takes focus into the drawer, inerts the covered columns, and returns focus on close', () => {
    frameWidth = 390
    const { frame, instance, getByTestId } = mountFrame()
    const pageControl = getByTestId('page-control')
    expect(inertState(frame)).toEqual([false, false, false])
    act(() => { pageControl.focus() })
    expect(document.activeElement).toBe(pageControl)
    act(() => { instance.actions.toggleSidebar() })
    const drawer = getByTestId('sidebar-content').parentElement!
    // Entry: the column takes focus and the covered page leaves both the tab
    // order and the accessibility tree.
    expect(drawer.tabIndex).toBe(-1)
    expect(document.activeElement).toBe(drawer)
    expect(inertState(frame)).toEqual([true, true, true])
    // Closing swaps the inert state to the hidden drawer column and hands
    // focus back to the control the drawer was opened from.
    act(() => { instance.actions.toggleSidebar() })
    expect(inertState(frame)).toEqual([false, false, false])
    expect(drawer.hasAttribute('inert')).toBe(true)
    expect(document.activeElement).toBe(pageControl)
  })

  it('returns focus to the opening control when Escape dismisses the drawer', () => {
    frameWidth = 390
    const { instance, getByTestId } = mountFrame()
    const pageControl = getByTestId('page-control')
    act(() => { pageControl.focus() })
    act(() => { instance.actions.toggleSidebar() })
    expect(document.activeElement).toBe(getByTestId('sidebar-content').parentElement)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })) })
    expect(instance.getSnapshot().layoutInfo.narrowExpanded).toBe(false)
    expect(document.activeElement).toBe(pageControl)
  })

  it('leaves focus untouched when the frame mounts in the handset band', () => {
    frameWidth = 390
    const opener = document.createElement('button')
    opener.setAttribute('data-sidebar-fab-opener', '')
    const elsewhere = document.createElement('button')
    document.body.append(opener, elsewhere)
    try {
      elsewhere.focus()
      mountFrame()
      expect(document.activeElement).toBe(elsewhere)
    } finally {
      opener.remove()
      elsewhere.remove()
    }
  })

  it('returns focus to the replacement handset opener when the opening control unmounts', () => {
    frameWidth = 390
    const { instance } = mountFrame()
    const opener = document.createElement('button')
    opener.setAttribute('data-sidebar-fab-opener', '')
    document.body.append(opener)
    const replacement = document.createElement('button')
    replacement.setAttribute('data-sidebar-fab-opener', '')
    try {
      opener.focus()
      act(() => { instance.actions.toggleSidebar() })
      opener.remove()
      document.body.append(replacement)
      act(() => { instance.actions.toggleSidebar() })
      expect(document.activeElement).toBe(replacement)
    } finally {
      opener.remove()
      replacement.remove()
    }
  })
})

describe('AppFrame drawer edge swipe', () => {
  const drawerCol = (frame: HTMLElement) => frame.querySelector<HTMLElement>('[data-testid="sidebar-content"]')!.parentElement!
  const scrimOf = (frame: HTMLElement) => frame.querySelector<HTMLElement>('[data-sidebar-mask]')!
  const expanded = (instance: ReturnType<typeof mountFrame>['instance']) =>
    instance.getSnapshot().layoutInfo.narrowExpanded

  it('opens the drawer from a left-edge swipe, tracks the pointer, and stays open past 35%', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    swipe(frame, 'pointerdown', 30, 100)
    // Sub-slop travel schedules nothing; a diagonal move with horizontal
    // dominance engages the gesture and opens the drawer.
    swipe(frame, 'pointermove', 38, 104)
    expect(animationFrames.size).toBe(0)
    swipe(frame, 'pointermove', 60, 120)
    expect(expanded(instance)).toBe(true)
    expect(frame.hasAttribute('data-sidebar-gesture')).toBe(true)
    swipe(frame, 'pointermove', 120, 130)
    expect(animationFrames.size).toBe(1)
    act(flushFrames)
    expect(drawerCol(frame).style.transform).toBe('translateX(-190px)')
    expect(scrimOf(frame).style.opacity).toBe(String(90 / 280))
    swipe(frame, 'pointerup', 160, 140)
    // 130/280 ≈ 46% of the travel: the drawer stays open, inline styles clear.
    expect(expanded(instance)).toBe(true)
    expect(frame.hasAttribute('data-sidebar-gesture')).toBe(false)
    expect(drawerCol(frame).style.transform).toBe('')
    expect(scrimOf(frame).style.opacity).toBe('')
    expect(frame.hasPointerCapture(1)).toBe(false)
  })

  it('snaps a short open swipe back closed', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    swipe(frame, 'pointerdown', 30)
    swipe(frame, 'pointermove', 80)
    act(flushFrames)
    expect(drawerCol(frame).style.transform).toBe('translateX(-230px)')
    swipe(frame, 'pointerup', 80)
    // 50/280 ≈ 18%: the drawer settles closed; the cleanup frame then drops
    // the tracked inline position.
    expect(expanded(instance)).toBe(false)
    act(flushFrames)
    expect(animationFrames.size).toBe(0)
    expect(drawerCol(frame).style.transform).toBe('')
    expect(scrimOf(frame).style.opacity).toBe('')
  })

  it('cancels the pending tracking frame when the swipe releases', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    swipe(frame, 'pointerdown', 30)
    swipe(frame, 'pointermove', 100)
    expect(animationFrames.size).toBe(1)
    swipe(frame, 'pointerup', 100)
    // The tracking frame is canceled; the settling toggle queues only the
    // cleanup frame that drops the inline position.
    expect(animationFrames.size).toBe(1)
    act(flushFrames)
    expect(animationFrames.size).toBe(0)
    // 70/280 = 25%: the short swipe snaps back.
    expect(expanded(instance)).toBe(false)
  })

  it('ignores a swipe that starts outside the left-edge strip', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    swipe(frame, 'pointerdown', 100)
    swipe(frame, 'pointermove', 300)
    act(flushFrames)
    swipe(frame, 'pointerup', 300)
    expect(expanded(instance)).toBe(false)
    expect(frame.hasAttribute('data-sidebar-gesture')).toBe(false)
    expect(frame.hasPointerCapture(1)).toBe(false)
  })

  it('lets a mouse drag select text instead of driving the drawer either way', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    // A mouse drag from the left edge arms no open gesture: text selection
    // keeps the drag, the drawer stays closed, the pointer goes uncaptured.
    swipe(frame, 'pointerdown', 30, 100, 1, 0, 'mouse')
    swipe(frame, 'pointermove', 300, 100, 1, 0, 'mouse')
    act(flushFrames)
    swipe(frame, 'pointerup', 300, 100, 1, 0, 'mouse')
    expect(expanded(instance)).toBe(false)
    expect(frame.hasAttribute('data-sidebar-gesture')).toBe(false)
    expect(frame.hasPointerCapture(1)).toBe(false)
    // A touch swipe opens the drawer; a full-travel mouse drag then closes
    // nothing either.
    swipe(frame, 'pointerdown', 30)
    swipe(frame, 'pointermove', 300)
    swipe(frame, 'pointerup', 300)
    expect(expanded(instance)).toBe(true)
    swipe(frame, 'pointerdown', 300, 100, 1, 0, 'mouse')
    swipe(frame, 'pointermove', 50, 100, 1, 0, 'mouse')
    act(flushFrames)
    swipe(frame, 'pointerup', 50, 100, 1, 0, 'mouse')
    expect(expanded(instance)).toBe(true)
    expect(frame.hasAttribute('data-sidebar-gesture')).toBe(false)
  })

  it('ignores a secondary button and a second pointer', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    swipe(frame, 'pointerdown', 30, 0, 1, 2)
    swipe(frame, 'pointermove', 200)
    expect(expanded(instance)).toBe(false)
    swipe(frame, 'pointerdown', 30)
    swipe(frame, 'pointerdown', 50, 0, 9)
    swipe(frame, 'pointermove', 300, 0, 9)
    swipe(frame, 'pointerup', 300, 0, 9)
    expect(expanded(instance)).toBe(false)
    swipe(frame, 'pointermove', 100)
    act(flushFrames)
    expect(expanded(instance)).toBe(true)
    swipe(frame, 'pointerup', 100)
    // 70/280 = 25%: the first pointer's short swipe snaps back.
    expect(expanded(instance)).toBe(false)
  })

  it('cedes vertical-dominant travel to scrolling', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    swipe(frame, 'pointerdown', 30, 100)
    swipe(frame, 'pointermove', 34, 200)
    swipe(frame, 'pointermove', 200, 210)
    act(flushFrames)
    swipe(frame, 'pointerup', 200, 210)
    expect(expanded(instance)).toBe(false)
    expect(frame.hasAttribute('data-sidebar-gesture')).toBe(false)
  })

  it('closes the drawer on a left swipe that travels past 35%', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    swipe(frame, 'pointerdown', 300)
    swipe(frame, 'pointermove', 250)
    // A close swipe keeps the drawer open and settles only at release.
    expect(expanded(instance)).toBe(true)
    expect(frame.hasAttribute('data-sidebar-gesture')).toBe(true)
    act(flushFrames)
    expect(drawerCol(frame).style.transform).toBe('translateX(-50px)')
    expect(scrimOf(frame).style.opacity).toBe(String(1 - 50 / 280))
    swipe(frame, 'pointerup', 150)
    // 150/280 ≈ 54% of the closing travel: the drawer settles closed; the
    // cleanup frame drops the tracked inline position.
    expect(expanded(instance)).toBe(false)
    expect(frame.hasAttribute('data-sidebar-gesture')).toBe(false)
    act(flushFrames)
    expect(drawerCol(frame).style.transform).toBe('')
    expect(scrimOf(frame).style.opacity).toBe('')
  })

  it('keeps the drawer open when a close swipe falls short', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    swipe(frame, 'pointerdown', 300)
    swipe(frame, 'pointermove', 260)
    act(flushFrames)
    expect(drawerCol(frame).style.transform).toBe('translateX(-40px)')
    swipe(frame, 'pointerup', 260)
    // 40/280 ≈ 14%: the drawer swings back and stays open.
    expect(expanded(instance)).toBe(true)
    expect(drawerCol(frame).style.transform).toBe('')
    expect(scrimOf(frame).style.opacity).toBe('')
  })

  it('restores the drawer when the pointer cancels mid-swipe', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    swipe(frame, 'pointerdown', 300)
    swipe(frame, 'pointermove', 200)
    act(flushFrames)
    swipe(frame, 'pointercancel', 200)
    expect(expanded(instance)).toBe(true)
    expect(drawerCol(frame).style.transform).toBe('')
    expect(frame.hasPointerCapture(1)).toBe(false)
  })

  it('closes the drawer again when an open swipe loses pointer capture', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    swipe(frame, 'pointerdown', 30)
    swipe(frame, 'pointermove', 100)
    act(flushFrames)
    expect(expanded(instance)).toBe(true)
    swipe(frame, 'lostpointercapture', 100)
    expect(expanded(instance)).toBe(false)
  })

  it('settles a cancelled swipe without reopening a drawer Escape already closed', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    swipe(frame, 'pointerdown', 30)
    swipe(frame, 'pointermove', 100)
    expect(expanded(instance)).toBe(true)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })) })
    expect(expanded(instance)).toBe(false)
    act(flushFrames)
    swipe(frame, 'pointercancel', 100)
    expect(expanded(instance)).toBe(false)
    expect(frame.hasAttribute('data-sidebar-gesture')).toBe(false)
    expect(drawerCol(frame).style.transform).toBe('')
  })

  it('stays inert above the overlay breakpoint', () => {
    frameWidth = 800
    const { frame, instance } = mountFrame()
    swipe(frame, 'pointerdown', 30)
    swipe(frame, 'pointermove', 200)
    act(flushFrames)
    swipe(frame, 'pointerup', 200)
    expect(expanded(instance)).toBe(false)
    expect(tracks(frame)).toEqual([56, 0])
  })

  it('leaves an edge tap to the click handlers', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    swipe(frame, 'pointerdown', 30)
    swipe(frame, 'pointerup', 32)
    expect(expanded(instance)).toBe(false)
    expect(frame.hasPointerCapture(1)).toBe(false)
    expect(frame.hasAttribute('data-sidebar-gesture')).toBe(false)
  })

  it('drops a queued swipe frame on unmount', () => {
    frameWidth = 390
    const { frame, unmount } = mountFrame()
    swipe(frame, 'pointerdown', 30)
    swipe(frame, 'pointermove', 100)
    expect(animationFrames.size).toBe(1)
    unmount()
    expect(animationFrames.size).toBe(0)
    // A candidate that never moved carries no frame either.
    const second = mountFrame()
    swipe(second.frame, 'pointerdown', 30)
    second.unmount()
  })
})

describe('AppFrame normal width concessions', () => {
  it('measures the frame, not the window, before choosing the first-open preference', () => {
    frameWidth = 1000
    const { instance, rightOwner } = mountFrame(1920)
    expect(instance.getSnapshot().layoutInfo.viewportWidth).toBe(1000)
    expect(rightOwner()).toEqual({ width: 450, viewportWidth: 1000, canShow: true })
    act(() => { instance.actions.openRightbar(true, false) })
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(450)
    resize(1920)
    expect(rightOwner().width).toBe(450)
  })

  it('shrinks the right panel to 300px, drops its track, and only then squeezes center', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.setSidebar(420); instance.actions.openRightbar(true, false) })
    resize(1200)
    // The template carries the ratio-clamped preference; the panel (rightOwner
    // width) reports the resolved squeeze.
    expect(tracks(frame)).toEqual([420, 840])
    expect(rightOwner()).toEqual({ width: 380, viewportWidth: 1200, canShow: true })
    resize(1120)
    expect(tracks(frame)).toEqual([420, 784])
    resize(1119)
    expect(tracks(frame)).toEqual([420, 0])
    expect(rightOwner()).toEqual({ width: 0, viewportWidth: 1119, canShow: false })
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    expect(instance.getSnapshot().layoutInfo).toMatchObject({ rightbarShown: true, rightbar: 864 })
    act(() => { instance.actions.closeRightbar() })
    resize(455)
    // 455px is inside the overlay band: the closed sidebar owns no rail track
    // there, because the floating brand button replaces it.
    expect(tracks(frame)).toEqual([0, 0])
    resize(1920)
    expect(tracks(frame)).toEqual([420, 0])
  })

  it('uses the post-collapse left rail to permit a narrow first opening', () => {
    frameWidth = 800
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([280, 0])
    expect(rightOwner()).toEqual({ width: 344, viewportWidth: 800, canShow: true })
    act(() => { instance.actions.openRightbar(true, false) })
    expect(tracks(frame)).toEqual([56, 360])
    expect(instance.getSnapshot().layoutInfo).toMatchObject({ narrowExpanded: false, rightbar: 360 })
    expect(rightOwner().canShow).toBe(true)
  })

  it.each([[768, 312, true], [767, 345, true], [700, 300, true], [699, 0, false]] as const)('reports eligibility at %ipx', (width, rightbar, canShow) => {
    frameWidth = width
    const { instance, rightOwner } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    expect(rightOwner()).toEqual({ width: rightbar, viewportWidth: width, canShow })
  })

  it('does not anticipate another left collapse after the right panel is already shown', () => {
    frameWidth = 800
    const { instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false); instance.actions.toggleSidebar() })
    expect(rightOwner().canShow).toBe(false)
  })

  it('auto-collapses only below 1024px and preserves the wide sidebar preference', () => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.setSidebar(400) })
    resize(1024)
    expect(tracks(frame)[0]).toBe(400)
    resize(1023)
    expect(tracks(frame)[0]).toBe(56)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)[0]).toBe(400)
    resize(980)
    expect(tracks(frame)[0]).toBe(400)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)[0]).toBe(56)
    resize(1920)
    expect(tracks(frame)[0]).toBe(400)
  })

  it('re-expands a wide-closed sidebar at the default width while narrow', () => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    resize(980)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)[0]).toBe(280)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(0)
  })
})

describe('AppFrame right panel presentation', () => {
  it('releases the fullscreen track with the instant marker while clearing fullscreen', () => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.openRightbar(true, true) })
    expect(tracks(frame)).toEqual([280, 864])
    act(() => { instance.actions.closeRightbar() })
    expect(tracks(frame)).toEqual([280, 0])
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
    expect(frame.dataset.rightbarInstant).toBe('true')
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    act(() => { instance.actions.closeRightbar() })
    expect(frame.dataset.rightbarInstant).toBe('true')
  })

  it('marks restoration instant without suppressing the following normal close', () => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.openRightbar(true, true) })
    act(() => { instance.actions.openRightbar(true, false) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
    expect(frame.dataset.rightbarInstant).toBe('true')
    act(() => { instance.actions.closeRightbar() })
    expect(tracks(frame)).toEqual([280, 0])
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
    expect(frame.dataset.rightbarInstant).toBeUndefined()
  })

  it.each(['setSidebar', 'toggleSidebar', 'setRightbar', 'viewport', 'open'] as const)('reenables normal transitions after %s', (action) => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.openRightbar(true, true); instance.actions.closeRightbar() })
    expect(frame.dataset.rightbarInstant).toBe('true')
    act(() => {
      if (action === 'viewport') resize(1800)
      else if (action === 'open') instance.actions.openRightbar(true, false)
      else if (action === 'toggleSidebar') instance.actions.toggleSidebar()
      else instance.actions[action](350)
    })
    expect(frame.dataset.rightbarInstant).toBeUndefined()
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
  })

  it('eases tracks only across a discrete toggle, never for viewport updates', () => {
    const { frame, instance } = mountFrame()
    expect(frame.dataset.animating).toBeUndefined()
    // Window-driven track updates follow the frame edge instantly.
    resize(1600)
    expect(frame.dataset.animating).toBeUndefined()
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.dataset.animating).toBe('true')
    // Foreign transition ends (e.g. the handle's left) do not settle it...
    act(() => {
      frame.dispatchEvent(Object.assign(new Event('transitionend'), { propertyName: 'left' }))
    })
    expect(frame.dataset.animating).toBe('true')
    // ...the track transition's own end does.
    act(() => {
      frame.dispatchEvent(Object.assign(new Event('transitionend'), { propertyName: 'grid-template-columns' }))
    })
    expect(frame.dataset.animating).toBeUndefined()
  })

  it('lands the responsive auto-collapse instantly, keeping user toggles eased', () => {
    const { frame, instance } = mountFrame()
    // Shrinking across the breakpoint flips the collapse in the same update as
    // the viewport change: no easing, the tracks land with the window edge.
    resize(900)
    expect(frame.dataset.sidebarCollapsed).toBe('true')
    expect(frame.dataset.animating).toBeUndefined()
    // A user toggle at the now-stable viewport still eases.
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.dataset.animating).toBe('true')
  })

  it('skips drawer entry motion from a collapsed rail while retaining explicit toggle motion', () => {
    const { frame, instance } = mountFrame()
    resize(768)
    expect(frame.dataset.sidebarInstant).toBeUndefined()
    resize(767)
    expect(frame.dataset.sidebarInstant).toBe('true')
    resize(766)
    expect(frame.dataset.sidebarInstant).toBe('true')
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.dataset.sidebarInstant).toBeUndefined()
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.dataset.sidebarInstant).toBeUndefined()
    resize(768)
    resize(767)
    expect(frame.dataset.sidebarInstant).toBe('true')
  })

  it('retains drawer entry motion when resizing an expanded sidebar', () => {
    const { frame } = mountFrame()
    resize(767)
    expect(frame.dataset.sidebarCollapsed).toBe('true')
    expect(frame.dataset.sidebarInstant).toBeUndefined()
  })

  it('animates the rightbar track flip and settles by timeout without a transition end', () => {
    vi.useFakeTimers()
    try {
      const { frame, instance } = mountFrame()
      act(() => { instance.actions.openRightbar(true, false) })
      expect(frame.dataset.animating).toBe('true')
      // Covered or reduced-motion frames fire no transitionend; the timeout settles.
      act(() => { vi.advanceTimersByTime(600) })
      expect(frame.dataset.animating).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps fullscreen suppression independent from resetting the instant marker', () => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.openRightbar(true, true) })
    act(() => { instance.actions.setSidebar(350) })
    expect(frame.dataset.rightbarInstant).toBeUndefined()
    expect(frame.dataset.rightbarFullscreen).toBe('true')
  })

  it('preserves normal tracks through fullscreen and hides the outer resize handle', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(handleFor(frame, 'rightbar').style.left).toBe('1056px')
    act(() => { instance.actions.openRightbar(true, true) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(rightOwner().width).toBe(864)
    expect(frame.dataset.rightbarFullscreen).toBe('true')
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    act(() => { instance.actions.openRightbar(true, false) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(handleFor(frame, 'rightbar').style.left).toBe('1056px')
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
    act(() => { instance.actions.closeRightbar() })
    expect(tracks(frame)).toEqual([280, 0])
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
  })

  it('inserts a fullscreen track and its transition-suppression marker in the same render', () => {
    const { frame, instance } = mountFrame()
    expect(tracks(frame)).toEqual([280, 0])
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
    act(() => { instance.actions.openRightbar(true, true) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(frame.dataset.rightbarFullscreen).toBe('true')
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    act(() => { instance.actions.openRightbar(true, false) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
  })

  it('retains fullscreen without a track when normal columns cannot fit', () => {
    frameWidth = 699
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(false, true) })
    expect(tracks(frame)).toEqual([0, 0])
    expect(rightOwner()).toEqual({ width: 0, viewportWidth: 699, canShow: false })
    expect(instance.getSnapshot().layoutInfo.rightbarShown).toBe(true)
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
  })

  it('keeps resolved panel width independent of the requested track', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(false, false) })
    resize(1100)
    expect(tracks(frame)).toEqual([280, 0])
    expect(rightOwner().width).toBe(420)
    drag(handleFor(frame, 'rightbar'), 680, 690)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(410)
    expect(rightOwner().width).toBe(410)
    expect(tracks(frame)[1]).toBe(0)
  })
})

describe('AppFrame pointer resizing', () => {
  it('updates columns during the gesture and freezes the drag-start width', () => {
    const { frame, instance } = mountFrame()
    const handle = handleFor(frame, 'sidebar')
    pointer(handle, 'pointerdown', 280)
    expect(frame.dataset.dragging).toBe('true')
    pointer(handle, 'pointermove', 320)
    pointer(handle, 'pointermove', 340)
    expect(animationFrames.size).toBe(1)
    act(flushFrames)
    expect(tracks(frame)[0]).toBe(340)
    pointer(handle, 'pointermove', 360)
    act(flushFrames)
    expect(tracks(frame)[0]).toBe(360)
    pointer(handle, 'pointerup', 360)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(360)
    expect(frame.dataset.dragging).toBeUndefined()
    expect(handle.hasPointerCapture(1)).toBe(false)
  })

  it('tells the sidebar its width eases with the tracks only outside a drag', () => {
    const { frame, instance, sidebarOwner } = mountFrame()
    expect(sidebarOwner().animating).toBe(false)
    act(() => { instance.actions.toggleSidebar() })
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.hasAttribute('data-animating')).toBe(true)
    expect(sidebarOwner().animating).toBe(true)
    pointer(handleFor(frame, 'sidebar'), 'pointerdown', 280)
    expect(frame.hasAttribute('data-animating')).toBe(true)
    expect(sidebarOwner().animating).toBe(false)
  })

  it('starts a conceded right drag at its actual width, shared by panel and track', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false) })
    resize(1100)
    const handle = handleFor(frame, 'rightbar')
    expect(rightOwner().width).toBe(420)
    expect(tracks(frame)[1]).toBe(770)
    expect(handle.style.left).toBe('680px')
    drag(handle, 680, 690)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(410)
    expect(rightOwner().width).toBe(410)
    expect(tracks(frame)[1]).toBe(410)
    expect(handle.style.left).toBe('690px')
  })

  it('keeps a conceded right preference on a press without travel', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false) })
    resize(1100)
    const handle = handleFor(frame, 'rightbar')
    pointer(handle, 'pointerdown', 680)
    pointer(handle, 'pointermove', 680)
    act(flushFrames)
    pointer(handle, 'pointerup', 680)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(864)
    expect(rightOwner().width).toBe(420)
    pointer(handle, 'pointerdown', 680)
    pointer(handle, 'pointermove', 700)
    pointer(handle, 'pointerup', 680)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(420)
  })

  it('widens to the 70% limit and shrinks to 300px through pointer input', () => {
    frameWidth = 3000
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.toggleSidebar(); instance.actions.openRightbar(true, false) })
    drag(handleFor(frame, 'rightbar'), 1650, 0)
    expect(rightOwner().width).toBe(2100)
    expect(tracks(frame)[1]).toBe(2100)
    drag(handleFor(frame, 'rightbar'), 900, 3000)
    expect(rightOwner().width).toBe(300)
    expect(tracks(frame)[1]).toBe(300)
  })

  it('commits the pointerup coordinate and cancels its pending animation frame', () => {
    const { frame, instance } = mountFrame()
    const handle = handleFor(frame, 'sidebar')
    pointer(handle, 'pointerdown', 280)
    pointer(handle, 'pointermove', 320)
    pointer(handle, 'pointerup', 360)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(360)
    expect(animationFrames.size).toBe(0)
    act(flushFrames)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(360)
  })

  it('ignores uncaptured motion, secondary buttons, and a second pointer', () => {
    const { frame, instance } = mountFrame()
    const handle = handleFor(frame, 'sidebar')
    pointer(handle, 'pointermove', 500, 9)
    pointer(handle, 'pointerup', 500, 9)
    pointer(handle, 'pointercancel', 500, 9)
    pointer(handle, 'pointerdown', 500, 9, 2)
    expect(frame.dataset.dragging).toBeUndefined()
    pointer(handle, 'pointerdown', 280)
    pointer(handle, 'pointerdown', 500, 9)
    pointer(handle, 'pointermove', 500, 9)
    pointer(handle, 'pointerup', 500, 9)
    expect(animationFrames.size).toBe(0)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(280)
    pointer(handle, 'pointerup', 300)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(300)
  })

  it.each(['pointercancel', 'lostpointercapture'])('ends %s without committing queued motion', (event) => {
    const { frame, instance } = mountFrame()
    const handle = handleFor(frame, 'sidebar')
    pointer(handle, 'pointerdown', 280)
    pointer(handle, 'pointermove', 340)
    if (event === 'lostpointercapture') handle.releasePointerCapture(1)
    pointer(handle, event, 340)
    act(flushFrames)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(280)
    expect(animationFrames.size).toBe(0)
    expect(frame.dataset.dragging).toBeUndefined()
    expect(handle.hasPointerCapture(1)).toBe(false)
  })

  it.each(['fullscreen', 'close', 'unmount'])('cancels a pending drag on %s', (change) => {
    const { frame, instance, unmount } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false) })
    const handle = handleFor(frame, 'rightbar')
    pointer(handle, 'pointerdown', 1056)
    pointer(handle, 'pointermove', 1000)
    act(() => {
      if (change === 'fullscreen') instance.actions.openRightbar(true, true)
      else if (change === 'close') instance.actions.closeRightbar()
      else unmount()
    })
    const settled = instance.getSnapshot()
    act(flushFrames)
    expect(instance.getSnapshot()).toBe(settled)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(864)
    expect(animationFrames.size).toBe(0)
    expect(handle.hasPointerCapture(1)).toBe(false)
    if (change !== 'unmount') expect(frame.dataset.dragging).toBeUndefined()
  })
})

describe('AppFrame frame measurement lifecycle', () => {
  it('coalesces observer reports and publishes the latest frame measurement', () => {
    const { instance, rightOwner } = mountFrame()
    const observer = observers.at(-1)!
    act(() => {
      frameWidth = 900
      observer.fire()
      frameWidth = 1200
      observer.fire()
    })
    expect(animationFrames.size).toBe(1)
    expect(instance.getSnapshot().layoutInfo.viewportWidth).toBe(1920)
    act(flushFrames)
    expect(instance.getSnapshot().layoutInfo.viewportWidth).toBe(1200)
    expect(rightOwner().viewportWidth).toBe(1200)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBeNull()
  })

  it('retains the last positive measurement while the frame is hidden', () => {
    const { instance, rightOwner } = mountFrame()
    resize(0)
    expect(instance.getSnapshot().layoutInfo.viewportWidth).toBe(1920)
    expect(rightOwner().viewportWidth).toBe(1920)
  })

  it('disconnects the observer and prevents queued or late reports after unmount', () => {
    const { instance, unmount } = mountFrame()
    const observer = observers.at(-1)!
    frameWidth = 800
    act(() => { observer.fire() })
    expect(animationFrames.size).toBe(1)
    unmount()
    expect(observer.disconnected).toBe(true)
    expect(animationFrames.size).toBe(0)
    act(() => { observer.fire(); flushFrames() })
    expect(instance.getSnapshot().layoutInfo.viewportWidth).toBe(1920)
    expect(animationFrames.size).toBe(0)
  })
})

describe('folded landscape', () => {
  it('centers the sidebar while folded in landscape and restores its width without remounting', () => {
    frameWidth = 951
    const { frame, instance, sidebarOwner, getByTestId, unmount } = mountFrame()
    act(() => { instance.actions.setSidebar(360); instance.actions.toggleSidebar() })
    const sidebar = getByTestId('sidebar-content')
    expect(tracks(frame)[0]).toBe(360)
    fireEvent.transitionEnd(frame, { propertyName: 'grid-template-columns' })
    act(() => { foldedLandscape.set(true) })
    expect(tracks(frame)).toEqual([475.5, 0])
    expect(frame.dataset.animating).toBe('true')
    expect(sidebarOwner()).toEqual({ collapsed: false, width: 475.5, fab: false, drawer: false, animating: true })
    expect(frame.querySelector('[data-side="sidebar"]')).toBeNull()
    expect(getByTestId('sidebar-content')).toBe(sidebar)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)[0]).toBe(56)
    resize(767)
    expect(frame.dataset.animating).toBeUndefined()
    act(() => { instance.actions.toggleSidebar() })
    expect(sidebarOwner()).toEqual({ collapsed: false, width: 360, fab: true, drawer: true, animating: true })
    resize(951)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)[0]).toBe(475.5)
    fireEvent.transitionEnd(frame, { propertyName: 'grid-template-columns' })
    act(() => { foldedLandscape.set(false) })
    expect(tracks(frame)[0]).toBe(360)
    expect(frame.dataset.animating).toBe('true')
    expect(frame.querySelector('[data-side="sidebar"]')).not.toBeNull()
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(360)
    unmount()
  })
})

describe('sidebar drawer', () => {
  it('cancels an unfinished drawer toggle animation at the rail breakpoint', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.hasAttribute('data-animating')).toBe(true)
    resize(768)
    expect(frame.hasAttribute('data-animating')).toBe(false)
  })

  it('keeps the main content at full width while opening and closing the retained drawer', () => {
    frameWidth = 390
    const { frame, instance, sidebarOwner, getByTestId } = mountFrame()
    const sidebar = getByTestId('sidebar-content')
    const main = getByTestId('main-content')
    const leading = getByTestId('shell.leading-content')
    expect(tracks(frame)).toEqual([0, 0])
    expect(sidebarOwner()).toEqual({ collapsed: true, width: 280, fab: true, drawer: true, animating: false })
    expect(sidebar.parentElement?.hasAttribute('inert')).toBe(true)
    const mask = frame.querySelector('[data-sidebar-mask]')
    expect(mask).not.toBeNull()
    fireEvent.click(mask!)
    expect(sidebarOwner().collapsed).toBe(true)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([0, 0])
    expect(sidebarOwner().collapsed).toBe(false)
    expect(sidebar.parentElement?.hasAttribute('inert')).toBe(false)
    expect(main.closest('[inert]')).not.toBeNull()
    expect(leading.closest('[inert]')).not.toBeNull()
    expect(frame.querySelector('[data-side="sidebar"]')).toBeNull()
    fireEvent.click(frame.querySelector('[aria-hidden="true"]')!)
    expect(sidebarOwner().collapsed).toBe(true)
    expect(main.closest('[inert]')).toBeNull()
    expect(getByTestId('sidebar-content')).toBe(sidebar)
    expect(getByTestId('main-content')).toBe(main)
    expect(getByTestId('shell.leading-content')).toBe(leading)
    expect(frame.querySelector('[data-sidebar-mask]')).toBe(mask)
  })

  it('closes the drawer on navigation and restores the rail at 768px', () => {
    frameWidth = 767
    const { frame, instance, sidebarOwner } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    act(() => { instance.actions.selectPanel('plugins' as MainPanelId) })
    expect(sidebarOwner().collapsed).toBe(true)
    act(() => { instance.actions.toggleSidebar() })
    resize(768)
    expect(sidebarOwner()).toEqual({ collapsed: true, width: 56, fab: false, drawer: false, animating: false })
    expect(tracks(frame)).toEqual([56, 0])
    resize(767)
    expect(sidebarOwner().collapsed).toBe(true)
    expect(tracks(frame)).toEqual([0, 0])
  })
})
