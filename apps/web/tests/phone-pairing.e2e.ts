/** Operator authentication and paired-device restrictions through the shipped phone plugin. */
import { fileURLToPath } from 'node:url'
import type { Locator, Page } from 'playwright'
import { chromium } from 'playwright'
import { describe, expect, it, onTestFinished } from 'vitest'
import { compareOrRefreshGolden, launchWebScaffold, webSnapshotMode, WELCOME_NOTICE_COPY } from './scaffold.ts'
import { saveFailureShot, ZH_BROWSER_LOCALE } from './support.ts'
import { probeNonLoopbackIpv4 } from '../../../scripts/test-non-loopback-address.ts'

const MODE = webSnapshotMode()
// RFC 2544 addresses can be intercepted by a host's fake-IP proxy even when a listener binds them.
const LAN_HOST = await probeNonLoopbackIpv4(address => !/^198\.(?:18|19)\./u.test(address))
const MOB_PATCH = fileURLToPath(new URL('../../../packages/bundle/mob/cordis.patch.yml', import.meta.url))
const MOB_ANCHOR = fileURLToPath(new URL('../../../packages/bundle/mob/package.json', import.meta.url))
const EXPECTED = fileURLToPath(new URL('./expected/phone-pairing/access.expected.md', import.meta.url))
const UNAVAILABLE = fileURLToPath(new URL('./expected/phone-pairing/unavailable.expected.md', import.meta.url))

/**
 * Open Settings on the Connect-phone page.
 * @param page - the browser page holding a session.
 * @param welcomePending - whether this page opens with the first-run notice, which is dismissed first.
 * @returns the page's pairing region, the stable subtree both goldens capture
 *   (the address block above it names the run's ephemeral port).
 */
async function openPairing(page: Page, welcomePending = false): Promise<Locator> {
  await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  const welcome = page.getByRole('dialog', { name: WELCOME_NOTICE_COPY.zh.title })
  if (welcomePending && await welcome.isVisible()) {
    await welcome.getByRole('button', { name: WELCOME_NOTICE_COPY.zh.continueLabel }).click()
    await welcome.waitFor({ state: 'detached' })
  }
  // The desktop shell keeps Settings in the account menu; a handset folds the
  // rail into the drawer, whose bottom More entry opens the same menu. A wide
  // drawer renders the Settings row itself.
  const settingsItem = page.getByRole('menuitem', { name: '设置', exact: true })
  const account = page.getByRole('button', { name: '账号菜单', exact: true })
  const directSettings = page.getByRole('button', { name: '设置', exact: true })
  if (await account.isVisible()) {
    await account.click()
  } else if (await directSettings.isVisible()) {
    // A paired phone has no account menu but still reaches Settings from the
    // desktop sidebar footer, where the restricted phone page remains reachable.
    await directSettings.click()
  } else {
    await page.getByRole('button', { name: '打开侧边栏' }).click()
    // The drawer opens with an animation; the row exists as soon as it settles.
    const row = page.getByRole('button', { name: '设置', exact: true })
    const drawerSettled = await row.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false)
    if (drawerSettled) await row.click()
    else await page.getByRole('button', { name: '更多' }).last().click()
  }
  const menuOpened = await settingsItem.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true).catch(() => false)
  if (menuOpened) await settingsItem.click()
  await page.getByRole('navigation').getByRole('button', { name: '连接手机', exact: true }).click()
  return page.getByRole('region', { name: '配对', exact: true })
}

describe.skipIf(MODE === 'record')('web e2e: phone pairing', () => {
  it.skipIf(LAN_HOST === undefined)('lets an authenticated non-loopback operator approve a phone without granting it management rights', async () => {
    const scaffold = await launchWebScaffold({
      extraOverlayPath: MOB_PATCH,
      extraInstallAnchors: [MOB_ANCHOR],
      bindHost: LAN_HOST,
    })
    onTestFinished(() => scaffold.close())
    const browser = await chromium.launch({ args: ['--no-proxy-server'] })
    let observed: Page | undefined
    const pageErrors: string[] = []
    try {
      const desktop = await browser.newContext({ locale: ZH_BROWSER_LOCALE, viewport: { width: 1440, height: 1000 } })
      const operator = await desktop.newPage()
      observed = operator
      operator.on('pageerror', error => pageErrors.push(error.message))
      const navigation = await operator.goto(scaffold.authenticatedUrl)
      expect(navigation?.status()).toBe(200)
      const management = await openPairing(operator, true)
      // The collapsed card keeps only the current address; expanding it reveals
      // the deployment-wide policy this operator can change from the LAN page.
      expect(await operator.getByRole('combobox', { name: '绑定方式' }).count()).toBe(0)
      await operator.getByRole('button', { name: '访问地址', exact: true }).click()
      expect(await operator.getByRole('combobox', { name: '绑定方式' }).isEnabled()).toBe(true)
      await management.getByRole('button', { name: '生成配对码' }).click()
      const link = management.getByRole('textbox', { name: '加入链接' })
      await link.waitFor()
      const joinUrl = await link.inputValue()
      expect(new URL(joinUrl).hostname).toBe(LAN_HOST)
      expect(new URL(joinUrl).searchParams.has('token')).toBe(false)

      const phone = await browser.newContext({ locale: ZH_BROWSER_LOCALE, viewport: { width: 390, height: 844 }, hasTouch: true })
      const handset = await phone.newPage()
      observed = handset
      handset.on('pageerror', error => pageErrors.push(error.message))
      await handset.goto(joinUrl)
      await handset.getByText('请在电脑端确认这台手机以完成配对。').waitFor()
      await management.getByRole('button', { name: '允许', exact: true }).click()
      await handset.waitForURL(scaffold.baseUrl + '/')
      // The device credential, not the viewport, decides what this page may
      // manage; assert it in the desktop shell whose settings entry is the
      // account menu. The handset shell has its own scenario.
      await handset.setViewportSize({ width: 1440, height: 1000 })
      await handset.reload()
      const restricted = await openPairing(handset, true)
      await restricted.getByText('请打开启动器提供的认证链接来管理配对。已配对设备不能管理其他设备').waitFor()
      expect(await restricted.getByRole('button', { name: '生成配对码' }).count()).toBe(0)
      // A paired phone can expand the address facts but gets no policy controls.
      await handset.getByRole('button', { name: '访问地址', exact: true }).click()
      await handset.getByText(/当前页面不是本机地址/u).waitFor()
      expect(await handset.getByRole('combobox', { name: '绑定方式' }).count()).toBe(0)
      expect((await phone.request.get(new URL('/pair/devices', scaffold.baseUrl).href)).status()).toBe(403)
      await compareOrRefreshGolden(EXPECTED, await restricted.ariaSnapshot(), MODE)
      expect(pageErrors).toEqual([])

      // Revoking closes the phone's live Peer. The open page learns the auth
      // loss when the lazily fetched MCP roster is refused, then shows its
      // signed-out overlay; restoring re-admits the cookie for a reload.
      const revoke = management.getByRole('button', { name: '吊销凭证', exact: true })
      await revoke.waitFor()
      await revoke.click()
      await management.getByRole('button', { name: '恢复', exact: true }).waitFor()
      await handset.getByRole('dialog', { name: '设置', exact: true })
        .getByRole('button', { name: 'MCP', exact: true }).click()
      await handset.locator('[data-auth-required-screen]').waitFor()
      expect(await handset.locator('[data-auth-required-screen]').getByRole('status').textContent())
        .toBe('本设备的凭证已过期或被吊销。请在电脑端打开 设置 → 通用设置 → 连接手机，生成配对码后在本设备上打开该链接。')
      const restore = management.getByRole('button', { name: '恢复', exact: true })
      await restore.click()
      await management.getByRole('button', { name: '吊销凭证', exact: true }).waitFor()
      expect((await handset.reload())?.status()).toBe(200)
      await expect.poll(() => handset.locator('[data-auth-required-screen]').count()).toBe(0)
      expect(pageErrors).toEqual([])
    } catch (error) {
      console.error('phone pairing browser errors:', pageErrors)
      if (observed !== undefined) {
        await saveFailureShot(observed, 'phone-pairing')
      }
      throw error
    } finally {
      await browser.close()
    }
  })

  it('explains the concrete LAN bind when no phone address is configured', async () => {
    const scaffold = await launchWebScaffold({ extraOverlayPath: MOB_PATCH, extraInstallAnchors: [MOB_ANCHOR] })
    onTestFinished(() => scaffold.close())
    const browser = await chromium.launch({ args: ['--no-proxy-server'] })
    try {
      const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE, viewport: { width: 1440, height: 1000 } })
      await page.goto(scaffold.authenticatedUrl)
      const panel = await openPairing(page)
      await panel.getByRole('button', { name: '生成配对码' }).click()
      await panel.getByRole('alert').waitFor()
      expect(await panel.getByRole('img').count()).toBe(0)
      await compareOrRefreshGolden(UNAVAILABLE, await panel.ariaSnapshot(), MODE)
    } finally {
      await browser.close()
    }
  })
})
