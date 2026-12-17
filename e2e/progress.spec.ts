import { test, expect, type Page } from '@playwright/test'
import { emptyDraft, type Application, type Workspace } from '@offermaster/contracts'
import { choose, fillPicker } from './controls'

async function setup(page: Page) {
  const post = (path: string, data: unknown) => page.request.post('/api/' + path, { data })
  expect(
    (
      await post('register', {
        email: crypto.randomUUID() + '@example.test',
        password: 'testing-password',
      })
    ).ok(),
  ).toBeTruthy()
  const res = await post('apps', {
    ...emptyDraft(),
    company: '深海实验室',
    role: '平台开发',
    stage: '面试 / 沟通',
    step: '技术一面',
  })
  const app: Application = await res.json()
  expect(app.steps).toHaveLength(1)
  const read = async () =>
    ((await (await page.request.get('/api/workspace')).json()) as Workspace).apps[0]
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const detail = page.getByRole('dialog', { name: '申请详情' })
  await page.goto('/')
  await page.getByText('深海实验室', { exact: true }).click()
  await button('添加日程').click()
  await page.getByLabel('日程名称').fill('视频面试')
  await button('保存日程').click()
  await expect(detail).toContainText('视频面试')
  expect((await read()).activities[0].stepId).toBe(app.steps[0].id)
  return { read, button, detail }
}

test('并行环节、等待结果与跟进，只有确认才生效，撤销一起恢复', async ({ page }, info) => {
  const { read, button, detail } = await setup(page)
  await button('添加环节').click()
  await choose(page, '所属阶段', '测评 / 材料')
  await page.getByLabel('环节名称').fill('在线补测')
  await page.getByLabel('环节备注').fill('可与一面并行')
  await button('保存环节').click()
  await expect(detail).toContainText('在线补测')
  expect((await read()).step).toBe('技术一面')
  await button('完成').click()
  const progress = page.getByRole('dialog', { name: '完成日程' })
  await progress.getByText(/7 天后提醒/).click()
  await expect(progress).toContainText('等待面试结果')
  await progress.getByRole('button', { name: '取消' }).click()
  expect((await read()).activities[0].status).toBe('pending')
  await button('完成').click()
  await progress.getByText(/7 天后提醒/).click()
  await page.setViewportSize({ width: 390, height: 740 })
  await page.screenshot({ path: info.outputPath('progress-mobile.png'), animations: 'disabled' })
  await button('完成并更新').click()
  await expect(detail).toContainText('等待面试结果')
  await expect(detail).toContainText('跟进申请进展')
  const after = await read()
  expect(after.steps.map((s) => s.status)).toEqual(['waiting', 'active'])
  expect(after.activities[1]).toMatchObject({
    kind: 'followup',
    stepId: after.steps[0].id,
    status: 'pending',
    reminders: [0],
  })
  await button('撤销上次修改').click()
  await button('确认恢复').click()
  await expect(detail.locator('.om-agenda')).toHaveCount(1)
  await expect(detail).toContainText('待参加面试')
  await page.reload()
  await expect(page.getByRole('article')).toContainText('待参加面试')
  const restored = await read()
  expect(restored.activities).toHaveLength(1)
  expect(restored.activities[0].status).toBe('pending')
  expect(restored.steps.map((s) => s.status)).toEqual(['active', 'active'])
})

test('从工作台确认下一轮，保留关联、提醒和手动覆盖，收到 Offer 后继续跟进', async ({
  page,
}, info) => {
  const { read, button, detail } = await setup(page)
  await button('编辑').click()
  await page.getByLabel('下一步').fill('等电话')
  await button('保存修改').click()
  await expect(detail).toContainText('等电话')
  await button('关闭').click()
  await page.getByRole('menuitem', { name: '工作台' }).click()
  await button('完成').click()
  await page.getByText('收到下一轮面试邀请').click()
  await page.getByLabel('新环节名称').fill('技术二面')
  await fillPicker(page, '后续日期', '2031-04-28')
  await fillPicker(page, '后续时间', '14:30')
  const modal = page.getByRole('dialog', { name: '完成日程' })
  await expect(modal).toContainText('技术一面 → 已通过')
  await modal.getByText('确认后将保存').click()
  await page.screenshot({ path: info.outputPath('progress.png'), animations: 'disabled' })
  await button('完成并更新').click()
  await expect(button('技术二面')).toBeVisible()
  await page.reload()
  const app = await read()
  expect(app.waiting).toBe('等电话')
  expect(app.steps.map((s) => s.status)).toEqual(['passed', 'active'])
  expect(app.activities[1]).toMatchObject({
    start: '2031-04-28T06:30:00.000Z',
    stepId: app.steps[1].id,
    reminders: [1440, 60, 10],
  })
  await page.getByText('深海实验室', { exact: true }).click()
  await button('恢复自动').click()
  await expect(detail).toContainText('待参加面试')
  await page.screenshot({ path: info.outputPath('timeline.png'), animations: 'disabled' })
  await button('完成').click()
  await modal.getByText('收到 Offer').click()
  await button('完成并更新').click()
  await expect(detail).toContainText('待确认录用意向')
  expect(await read()).toMatchObject({ stage: '录用 / 决策', status: 'active', waiting: '' })
})

test('编辑时完成并跟进，收到新邀请后可选择取消旧跟进', async ({ page }) => {
  const { read, button, detail } = await setup(page)
  await detail.getByRole('button', { name: /^视频面试/ }).click()
  const editor = page.getByRole('dialog', { name: '编辑日程' })
  await editor.getByLabel('日程名称').fill('技术一面 · 视频')
  await choose(page, '状态', '已完成')
  await button('保存日程').click()
  const complete = page.getByRole('dialog', { name: '完成日程' })
  await complete.getByText(/7 天后提醒/).click()
  await button('完成并更新').click()
  await expect(editor).toBeHidden()
  await expect(detail).toContainText('等待面试结果')
  await button('推进申请').click()
  const progress = page.getByRole('dialog', { name: '推进申请' })
  await progress.getByText('收到下一轮面试邀请').click()
  await progress.getByLabel('新环节名称').fill('主管面')
  await progress.getByRole('checkbox', { name: /跟进申请进展/ }).check()
  await button('确认更新').click()
  await expect(detail).toContainText('待确认面试时间')
  const app = await read()
  expect(app.activities.map((a) => a.status)).toEqual(['done', 'cancelled'])
  expect(app.activities[0].title).toBe('技术一面 · 视频')
  expect(app.steps[1].name).toBe('主管面')
})

test('环节和多个日程一次保存，删除可转移日程并撤销', async ({ page }, info) => {
  const { read, button, detail } = await setup(page)
  const before = await read()
  await button('添加环节').click()
  await page.getByLabel('环节名称').fill('技术二面')
  await button('添加日程').click()
  await expect(page.getByLabel('日程名称')).toHaveValue('技术二面')
  await fillPicker(page, '开始日期', '2031-04-15')
  await fillPicker(page, '开始时间', '13:00')
  await page.getByRole('spinbutton', { name: '自定义提前分钟数' }).fill('35')
  await page.getByRole('button', { name: /^技术二面/ }).click()
  await button('添加日程').click()
  const second = page.locator('.om-linked .sc-fields').last()
  await second.getByText('截止任务', { exact: true }).click()
  await second.getByLabel('日程名称').fill('确认参会')
  await fillPicker(page, '截止日期', '2031-04-14')
  expect((await read()).version).toBe(before.version)
  await button('保存环节').click()
  await expect(detail.locator('.om-agenda')).toHaveCount(3)
  const added = await read()
  expect(added.version).toBe(before.version + 1)
  expect(added.activities[1].reminders).toContain(35)
  expect(added.activities.slice(1).map((a) => a.stepId)).toEqual([
    added.steps[1].id,
    added.steps[1].id,
  ])
  await button('编辑环节 技术二面').click()
  await page.getByLabel('环节名称').fill('主管面')
  await page.getByRole('button', { name: /^主管面/ }).click()
  await fillPicker(page, '开始时间', '15:30')
  await button('保存环节').click()
  await expect(detail.getByRole('button', { name: '删除环节 主管面' })).toBeVisible()
  const changed = await read()
  expect(changed.activities[1]).toMatchObject({
    id: added.activities[1].id,
    title: '主管面',
    start: '2031-04-15T07:30:00.000Z',
  })
  expect(changed.activities[2].title).toBe('确认参会')
  await button('删除环节 主管面').click()
  await choose(page, '日程去向', '转到 1 · 技术一面')
  await page.getByRole('checkbox', { name: /确认参会/ }).check()
  await page.screenshot({ path: info.outputPath('delete-step.png'), animations: 'disabled' })
  await button('确认删除环节').click()
  await expect(detail.locator('.om-steps')).not.toContainText('主管面')
  const removed = await read()
  expect(removed.steps).toHaveLength(1)
  expect(removed.version).toBe(changed.version + 1)
  expect(removed.activities.map((a) => a.stepId)).toEqual(
    removed.activities.map(() => before.steps[0].id),
  )
  expect(removed.activities.map((a) => a.status)).toEqual(['pending', 'pending', 'cancelled'])
  await button('撤销上次修改').click()
  await button('确认恢复').click()
  await expect(button('编辑环节 主管面')).toBeVisible()
  await page.reload()
  const recovered = await read()
  expect(recovered.steps).toEqual(changed.steps)
  expect(recovered.activities).toEqual(changed.activities)
})

test('删除主环节保留日程，重新关联后可随环节一并完成', async ({ page }, info) => {
  const { read, button, detail } = await setup(page)
  const original = await read()
  await button('删除环节 技术一面').click()
  await button('返回').click()
  expect((await read()).version).toBe(original.version)
  await button('删除环节 技术一面').click()
  await button('确认删除环节').click()
  await expect(detail).toContainText('还没有环节')
  const unlinked = await read()
  expect(unlinked).toMatchObject({ step: '', stage: original.stage, steps: [] })
  expect(unlinked.activities[0].stepId).toBeUndefined()
  expect(unlinked.activities[0].status).toBe('pending')
  await button('添加环节').click()
  await page.getByLabel('环节名称').fill('业务面')
  await page.getByRole('combobox', { name: '关联已有日程' }).click()
  await page.locator('.ant-select-item-option-content').filter({ hasText: '视频面试' }).click()
  await button('保存环节').click()
  await button('编辑环节 业务面').click()
  await choose(page, '环节状态', '等待结果')
  await page.setViewportSize({ width: 390, height: 740 })
  await page.screenshot({ path: info.outputPath('linked-mobile.png'), animations: 'disabled' })
  await button('一并完成待办').click()
  await button('保存环节').click()
  await expect(detail).toContainText('等待面试结果')
  const result = await read()
  expect(result.activities[0]).toMatchObject({
    id: original.activities[0].id,
    status: 'done',
    stepId: result.steps[0].id,
  })
})

test('新建申请时一起安排面试，未保存的环节调整可直接取消', async ({ page }) => {
  const { read, button, detail } = await setup(page)
  await button('关闭').click()
  await button('新增申请').click()
  await page.getByLabel('公司 / 申请名称').fill('蓝海网络')
  await choose(page, '当前阶段', '面试 / 沟通')
  await button('技术一面').click()
  await button('添加日程').click()
  await fillPicker(page, '开始日期', '2031-03-01')
  await button('保存申请').click()
  await expect(detail.locator('.om-agenda')).toContainText('技术一面')
  const saved = await read()
  expect(saved.activities[0].stepId).toBe(saved.steps[0].id)
  await button('编辑环节 技术一面').click()
  await page.getByLabel('环节名称').fill('未保存')
  await button('添加日程').click()
  await button('取消').click()
  await page.reload()
  expect(await read()).toEqual(saved)
})
