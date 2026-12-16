import { expect, test, type Page } from '@playwright/test'
import { emptyDraft, type Workspace } from '@offermaster/contracts'
import { choose, clickOption, fillPicker } from './controls'

test.beforeEach(async ({ page }) => {
  const account = await page.request.post('/api/register', {
    data: { email: 'forms-' + crypto.randomUUID() + '@example.test', password: 'testing-password' },
  })
  expect(account.ok()).toBe(true)
  const app = await page.request.post('/api/apps', {
    data: { ...emptyDraft(), company: '青杉设计', plan: '秋招' },
  })
  expect(app.ok()).toBe(true)
  await page.goto('/')
})

async function apps(page: Page) {
  const workspace: Workspace = await (await page.request.get('/api/workspace')).json()
  return workspace.apps
}

test('日程选择器区分夏令时的重复时刻，并在保存时加入自定义提醒', async ({ page }) => {
  await page.getByRole('navigation').getByText('工作台').click()
  await page.getByRole('button', { name: '新增日程' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('日程名称').fill('跨时区面试')
  await choose(page, '日程时区', '纽约时间 · America/New_York')
  await fillPicker(page, '开始日期', '2030-11-03')
  await fillPicker(page, '开始时间', '01:30')
  await choose(page, '开始时间的 UTC 偏移', 'UTC-05:00')
  const minutes = dialog.getByRole('spinbutton', { name: '自定义提前分钟数' })
  await minutes.fill('10081')
  await expect(dialog.getByRole('button', { name: '添加自定义提醒' })).toBeDisabled()
  await dialog.getByRole('button', { name: '保存日程' }).click()
  await expect(dialog.getByRole('alert')).toContainText('自定义提前分钟数应为')
  await minutes.fill('45')
  await dialog.getByRole('button', { name: '保存日程' }).click()
  await expect(dialog).toBeHidden()
  const [app] = await apps(page)
  expect(app.activities[0]).toMatchObject({
    start: '2030-11-03T06:30:00.000Z',
    timezone: 'America/New_York',
    reminders: expect.arrayContaining([45]),
  })
})

test('时间窗口切换仅日期后仍保留本地起止日期', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 810 })
  await page.getByRole('navigation').getByText('工作台').click()
  await page.getByRole('button', { name: '新增日程' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('时间窗口', { exact: true }).click()
  await dialog.getByLabel('日程名称').fill('在线测评')
  await dialog.getByRole('switch', { name: '仅日期' }).click()
  await fillPicker(page, '窗口开放', '2031-03-08')
  await fillPicker(page, '窗口截止', '2031-03-10')
  await dialog.getByRole('checkbox', { name: '开放时提醒' }).uncheck()
  await dialog.getByRole('button', { name: '保存日程' }).click()
  await expect(dialog).toBeHidden()
  const [app] = await apps(page)
  expect(app.activities[0]).toMatchObject({
    kind: 'window',
    dateOnly: true,
    start: '2031-03-08',
    end: '2031-03-10',
    remindOnOpen: false,
  })
})

test('文件选择只预览，手动映射阶段并确认后写入申请', async ({ page }) => {
  await page.getByRole('button', { name: '导入', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByText('选择 UTF-8 CSV 文件').click()
  await (
    await chooser
  ).setFiles({
    name: 'sample.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('公司,岗位,阶段\n临海科技,研发,特别环节'),
  })
  await expect(dialog.getByText('核对字段映射')).toBeVisible()
  expect(await apps(page)).toHaveLength(1)
  await choose(page, '阶段「特别环节」', '面试 / 沟通')
  await dialog.getByText('确认导入 1 条').click()
  await expect(dialog).toBeHidden()
  expect(await apps(page)).toContainEqual(
    expect.objectContaining({ company: '临海科技', stage: '面试 / 沟通' }),
  )
})

test('选择已有计划、输入自定义环节，再批量设置跟进日期', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('新增申请').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('公司 / 申请名称').fill('远帆网络')
  const plan = dialog.getByLabel('求职计划')
  await plan.click()
  await clickOption(page, '秋招')
  await expect(plan).toHaveValue('秋招')
  await dialog.getByLabel('具体环节').fill('线下交流会')
  await button('保存申请').click()
  await expect(dialog).toContainText('线下交流会')
  await button('关闭').click()
  await page.reload()
  await page.getByRole('radiogroup', { name: '申请视图' }).getByText('表格').click()
  await page.getByRole('checkbox', { name: '全选当前筛选结果' }).check()
  await fillPicker(page, '跟进日期', '2031-04-15')
  await button('应用').click()
  await expect(page.getByText('已批量更新 2 份申请')).toBeVisible()
  const saved = await apps(page)
  expect(saved).toContainEqual(
    expect.objectContaining({ company: '远帆网络', plan: '秋招', step: '线下交流会' }),
  )
  for (const app of saved)
    expect(app.activities[0]).toMatchObject({
      kind: 'followup',
      dateOnly: true,
      start: '2031-04-15',
    })
})

test('超出范围的作答时长不能自动沿用上一个有效值', async ({ page }) => {
  await page.getByRole('navigation').getByText('工作台').click()
  await page.getByRole('button', { name: '新增日程' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('时间窗口', { exact: true }).click()
  await dialog.getByLabel('日程名称').fill('限时测评')
  await fillPicker(page, '窗口开放日期', '2031-03-08')
  await fillPicker(page, '窗口截止日期', '2031-03-10')
  const duration = dialog.getByRole('spinbutton', { name: /作答时长/ })
  await duration.fill('60')
  await duration.fill('10081')
  await dialog.getByRole('button', { name: '保存日程' }).click()
  await expect(dialog.getByRole('alert')).toContainText('作答时长应为')
  await duration.fill('90')
  await dialog.getByRole('button', { name: '保存日程' }).click()
  await expect(dialog).toBeHidden()
  const [app] = await apps(page)
  expect(app.activities[0]).toMatchObject({ kind: 'window', duration: 90 })
})
