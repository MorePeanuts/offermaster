import { expect, test } from '@playwright/test'
import { DateTime } from 'luxon'
import { emptyDraft, type Activity } from '@offermaster/contracts'

test.beforeEach(async ({ page }) => {
  const account = await page.request.post('/api/register', {
    data: {
      email: 'layout-' + crypto.randomUUID() + '@example.test',
      password: 'testing-password',
    },
  })
  expect(account.ok()).toBe(true)
})

test('顶部导航在窄屏可用，申请弹窗始终居中，长表单操作可见', async ({ page }) => {
  await page.goto('/')
  const header = page.getByRole('banner')
  const nav = header.getByRole('navigation', { name: '主导航' })
  const dialog = page.getByRole('dialog', { name: '新增申请' })
  for (const [width, height] of [
    [1252, 850],
    [390, 690],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(nav.getByRole('button')).toHaveCount(4)
    await expect(nav.getByRole('button', { name: '设置' })).toBeInViewport()
    await header.getByRole('button', { name: '新增申请' }).click()
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('公司 / 申请名称')).toBeFocused()
    if (width === 1252) await page.screenshot({ path: test.info().outputPath('application.png') })
    await dialog.getByText('更多信息').click()
    const bounds = await dialog.boundingBox()
    if (!bounds) throw Error('未找到申请弹窗')
    expect(bounds.x).toBeGreaterThan(0)
    expect(bounds.y).toBeGreaterThan(0)
    expect(Math.abs(bounds.x * 2 + bounds.width - width)).toBeLessThan(2)
    expect(Math.abs(bounds.y * 2 + bounds.height - height)).toBeLessThan(2)
    await expect(dialog.getByRole('button', { name: '保存申请' })).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  }
})

test('工作台的时间和操作列在有额外按钮和冲突提示时保持对齐', async ({ page }) => {
  const day = DateTime.now().setZone('Asia/Shanghai').plus({ days: 1 }).startOf('day')
  const activity = (kind: Activity['kind'], title: string, start: number): Activity => ({
    id: crypto.randomUUID(),
    title,
    kind,
    status: 'pending',
    note: '',
    url: '',
    start: day.plus({ hours: start }).toUTC().toISO()!,
    timezone: 'Asia/Shanghai',
    dateOnly: false,
    reminders: [],
  })
  const response = await page.request.post('/api/apps', {
    data: {
      ...emptyDraft(),
      company: '日程布局测试',
      activities: [
        { ...activity('event', '技术一面', 14), end: day.plus({ hours: 15 }).toUTC().toISO() },
        { ...activity('event', 'HR 面试', 14.5), end: day.plus({ hours: 16 }).toUTC().toISO() },
        {
          ...activity('followup', '跟进反馈', 0),
          dateOnly: true,
          start: day.toISODate(),
          url: 'https://example.test/',
        },
        activity('deadline', '提交材料', 18),
      ],
    },
  })
  expect(response.ok()).toBe(true)
  await page.goto('/')
  await page.getByRole('navigation').getByText('工作台').click()
  const times = page.locator('.sc-dashboard .sc-time')
  await expect(times).toHaveCount(4)
  await expect(page.getByText('延后一天')).toBeVisible()
  await expect(page.getByText('打开链接')).toBeVisible()
  await expect(page.getByText(/重叠 30 分钟/)).toHaveCount(2)
  for (const width of [1512, 1252, 920, 800]) {
    await page.setViewportSize({ width, height: 850 })
    if (width === 1252)
      await page.screenshot({ path: test.info().outputPath('dashboard.png'), fullPage: true })
    for (const column of [
      times,
      page.getByRole('button', { name: '完成', exact: true }),
      page.getByRole('button', { name: '编辑', exact: true }),
    ]) {
      const offsets = await column.evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect().left),
      )
      expect(offsets).toHaveLength(4)
      expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThan(1)
    }
  }
})
