import { expect, test } from '@playwright/test'
import { emptyDraft, type Workspace } from '@offermaster/contracts'
import { fillPicker } from './controls'

test('从收藏到投递、预留笔试、冲突提示及录用截止，结案可核对遗留跟进', async ({ page }) => {
  const { request } = page
  const account = await request.post('/api/register', {
    data: { email: crypto.randomUUID() + '@example.test', password: 'journey-password' },
  })
  expect(account.ok()).toBeTruthy()
  const event = {
    kind: 'event',
    title: '其他公司面试',
    start: '2032-05-12T08:00:00Z',
    end: '2032-05-12T09:00:00Z',
    status: 'pending',
    id: crypto.randomUUID(),
    dateOnly: false,
    timezone: 'Asia/Shanghai',
    reminders: [60],
    note: '',
    url: '',
  }
  const other = await request.post('/api/apps', {
    data: { ...emptyDraft(), company: '春华', activities: [event] },
  })
  expect(other.ok()).toBeTruthy()
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog').last()
  const detail = page.getByRole('dialog', { name: '申请详情' })
  const app = async () =>
    ((await (await request.get('/api/workspace')).json()) as Workspace).apps.find(
      (a) => a.company === '秋实',
    )!
  await button('新增申请').click()
  await page.getByLabel('公司 / 申请名称').fill('秋实')
  await button('保存申请').click()
  await button('推进申请').click()
  await expect(dialog.getByRole('radio', { name: '已投递' })).toBeChecked()
  await dialog.getByText(/7 天后提醒/).click()
  await dialog.getByText('3 天', { exact: true }).click()
  await button('确认更新').click()
  await expect(detail).toContainText('简历筛选')
  await button('推进申请').click()
  await dialog.getByText('收到笔试 / 测评').click()
  await fillPicker(page, '窗口开放日期', '2032-05-12')
  await fillPicker(page, '窗口开放', '09:00')
  await fillPicker(page, '窗口截止日期', '2032-05-12')
  await fillPicker(page, '窗口截止', '18:00')
  await dialog.getByRole('spinbutton', { name: /作答时长/ }).fill('90')
  await dialog.getByRole('button', { name: /预留.*14:30/ }).click()
  await button('确认更新').click()
  await expect(detail).toContainText('预留作答')
  expect((await app()).activities[1].reservedAt).toBe('2032-05-12T06:30:00.000Z')
  await button('完成').click()
  await dialog.getByText(/7 天后提醒/).click()
  await dialog.getByLabel('环节复盘').fill('复习概率')
  await button('完成并更新').click()
  await expect(detail).toContainText('等待测评或材料反馈')
  await button('推进申请').click()
  await dialog.getByText('收到下一轮面试邀请').click()
  await dialog.getByLabel('新环节名称').fill('一面')
  await fillPicker(page, '后续日期', '2032-05-12')
  await fillPicker(page, '后续时间', '16:30')
  await expect(dialog).toContainText('可能冲突')
  await fillPicker(page, '后续时间', '18:30')
  await fillPicker(page, '结束日期（选填）', '2032-05-12')
  await fillPicker(page, '结束时间（选填）', '19:30')
  await expect(dialog).not.toContainText('冲突')
  await dialog.getByRole('checkbox', { name: /跟进申请进展/ }).uncheck()
  await button('确认更新').click()
  await expect(detail).toContainText('一面')
  await button('推进申请').click()
  await dialog.getByText('收到 Offer').click()
  await fillPicker(page, '后续日期', '2032-05-19')
  await dialog.getByRole('checkbox', { name: /跟进申请进展/ }).uncheck()
  await button('确认更新').click()
  await expect(detail).toContainText('待确认录用意向')
  expect((await app()).steps[1].note).toBe('复习概率')
  await button('结束申请').click()
  await expect(dialog.getByRole('checkbox', { name: /跟进申请进展/ })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: /答复录用意向/ })).not.toBeChecked()
})
