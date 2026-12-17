import { fillPicker } from './controls'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { DateTime } from 'luxon'
import { emptyDraft, type Workspace } from '@offermaster/contracts'

test('从日历安排二面，改期后只保留一场，工作台完成状态持久化', async ({ page }) => {
  const api = page.request
  const account = await api.post('/api/register', {
    data: {
      email: 'schedule-' + crypto.randomUUID() + '@example.test',
      password: 'testing-password',
    },
  })
  expect(account.ok()).toBe(true)
  const created = await api.post('/api/apps', {
    data: { ...emptyDraft(), company: '星屿科技', role: '数据分析实习生', stage: '面试 / 沟通' },
  })
  expect(created.ok()).toBe(true)
  const workspace = async (): Promise<Workspace> => (await api.get('/api/workspace')).json()
  const { user } = await workspace()
  const now = DateTime.now().setZone(user.timezone)
  const day = now.plus({ days: 14 })
  const date = day.toISODate()!
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')

  await page.goto('/')
  await page.getByRole('menuitem', { name: '日历', exact: true }).click()
  if (day.month !== now.month) await button('下个月').click()
  await button(date + '，0 项日程').click()
  await button('新增日程').click()
  await expect(dialog.getByRole('textbox', { name: '开始日期' })).toHaveValue(date)
  await expect(dialog.getByRole('textbox', { name: '开始时间', exact: true })).toHaveValue('09:00')
  await dialog.getByLabel('日程名称').fill('数据分析二面')
  await fillPicker(page, '开始时间', '14:00')
  await button('保存日程').click()
  await expect(dialog).toBeHidden()
  await expect(button(date + '，1 项日程')).toHaveAttribute('aria-pressed', 'true')
  const first = (await workspace()).apps[0].activities[0]
  expect(first.start).toBe(day.set({ hour: 14 }).startOf('hour').toUTC().toISO())

  await button('数据分析二面').click()
  await fillPicker(page, '开始时间', '16:00')
  await button('保存日程').click()
  await expect(dialog).toBeHidden()
  await page.reload()
  await page.getByRole('menuitem', { name: '工作台', exact: true }).click()
  await expect(page.getByText(day.toFormat('M/d') + ' 16:00', { exact: true })).toBeVisible()
  const updated = (await workspace()).apps[0]
  expect(updated.activities).toHaveLength(1)
  const newTime = day.set({ hour: 16 }).startOf('hour').toUTC()
  expect(updated.activities[0]).toMatchObject({
    id: first.id,
    start: newTime.toISO(),
    status: 'pending',
  })

  await button('数据分析二面').click()
  const download = page.waitForEvent('download')
  await button('导出日历文件').click()
  const ics = await readFile(await (await download).path(), 'utf8')
  expect(ics).toContain('DTSTART:' + newTime.toFormat("yyyyMMdd'T'HHmmss'Z'"))
  await button('取消').click()
  await button('完成').click()
  await button('仅完成日程').click()
  await expect(button('数据分析二面')).toHaveCount(0)
  await page.reload()
  await page.getByRole('menuitem', { name: '工作台', exact: true }).click()
  await button('已完成和已取消 · 1').click()
  await expect(button('数据分析二面')).toBeVisible()
  expect((await workspace()).apps[0].activities[0].status).toBe('done')
})

test('待补时间能直接补录对应申请，日历优先显示待参加的面试', async ({ page }) => {
  const request = page.request
  await request.post('/api/register', {
    data: { email: crypto.randomUUID() + '@example.test', password: 'checking-password' },
  })
  const app = await request.post('/api/apps', {
    data: { ...emptyDraft(), company: '海柏', stage: '面试 / 沟通', step: '业务面' },
  })
  expect(app.ok()).toBeTruthy()
  await page.goto('/')
  await page.getByRole('menuitem', { name: '工作台' }).click()
  await page.getByRole('button', { name: /待补时间.*1/ }).click()
  await page.getByText('补充日程').click()
  await expect(page.getByLabel('日程名称')).toHaveValue('业务面')
  const day = DateTime.now().setZone('Asia/Shanghai').toISODate()!
  await fillPicker(page, '开始日期', day)
  await fillPicker(page, '开始时间', '19:30')
  await page.getByText('保存日程').click()
  await expect(page.getByRole('button', { name: /待补时间.*0/ })).toBeVisible()
  await page.getByRole('menuitem', { name: '日历' }).click()
  await expect(page.locator('.sc-marker').first()).toContainText('19:30 海柏')
})
