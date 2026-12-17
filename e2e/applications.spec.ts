import { choose, selection } from './controls'
import { expect, test } from '@playwright/test'
import { emptyDraft } from '@offermaster/contracts'

test.beforeEach(async ({ page }) => {
  const email = 'board-' + crypto.randomUUID() + '@example.test'
  const response = await page.request.post('/api/register', {
    data: { email, password: 'testing-password' },
  })
  expect(response.ok()).toBeTruthy()
  await page.goto('/')
})

test('move, undo, pause, close, restore and delete the intended application', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const panel = page.getByRole('dialog')
  await button('新增申请').click()
  await panel.getByLabel('公司 / 申请名称').fill('青枫科技')
  await panel.getByLabel('岗位').fill('后端研发')
  await panel.getByLabel('求职计划').fill('秋招')
  await choose(page, '当前阶段', '面试 / 沟通')
  await button('技术二面').click()
  await button('保存申请').click()
  await expect(panel).toContainText('技术二面')
  await button('编辑').click()
  await panel.getByLabel('下一步').fill('等反馈')
  await panel.getByLabel('备注').fill('复盘系统设计')
  await button('保存修改').click()
  await expect(panel).toContainText('复盘系统设计')
  await button('关闭').click()

  const card = page.getByRole('article').filter({ hasText: '后端研发' })
  await expect(card).toContainText('等反馈')
  await card.getByLabel('青枫科技 切换阶段').click()
  await page.getByRole('menuitem', { name: '录用 / 决策' }).click()
  await expect(page.getByRole('region', { name: '录用 / 决策' })).toContainText('青枫科技')
  await card.getByText('青枫科技').click()
  await button('撤销上次修改').click()
  await button('确认恢复').click()
  await expect(panel.getByText('技术二面', { exact: true })).toBeVisible()
  await button('暂停申请').click()
  await expect(button('恢复申请')).toBeVisible()
  await button('结束申请').click()
  await choose(page, '申请结果', '主动退出')
  await button('确认结束').click()
  await expect(panel).toContainText('已结束 · 主动退出')
  await button('关闭').click()
  await page.reload()
  await choose(page, '申请状态', '已结束')
  await card.getByText('青枫科技').click()
  await button('恢复申请').click()
  await expect(button('暂停申请')).toBeVisible()
  await button('关闭').click()
  await expect(card).toHaveCount(0)
  await choose(page, '申请状态', '进行中')
  const target = page.getByRole('region', { name: '意向' })
  // Move past the activation distance and through the destination lane before releasing.
  await card.getByText('青枫科技').hover()
  const bounds = await target.boundingBox()
  if (!bounds) throw new Error('目标列尚未显示')
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 90, { steps: 12 })
  await expect(target).toHaveClass(/\bover\b/)
  await page.mouse.up()
  await expect(target).toContainText('青枫科技')
  await card.getByText('青枫科技').click()
  await button('永久删除').click()
  await button('确认永久删除').click()
  await expect(panel).toHaveCount(0)
  await page.reload()
  await expect(button('新建申请')).toBeVisible()
})

test('table edits persist and a batch action only affects selected applications', async ({
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const panel = page.getByRole('dialog')
  for (const company of ['南景集团', '秋实智能']) {
    await button('新增申请').click()
    await panel.getByLabel('公司 / 申请名称').fill(company)
    await button('保存申请').click()
    await expect(panel).toHaveAccessibleName('申请详情')
    await button('关闭').click()
  }
  await page.getByRole('radiogroup', { name: '申请视图' }).getByText('表格').click()
  const role = page.getByLabel('南景集团 职位')
  await role.fill('产品经理')
  await role.press('Enter')
  await expect(page.getByRole('status', { name: '操作反馈' })).toHaveText('已修改职位')
  await page.getByLabel('选择 南景集团 产品经理').check()
  await choose(page, '选择批量操作', '切换阶段')
  await choose(page, '目标阶段', '已提交')
  await button('应用').click()
  await expect(selection(page, '南景集团 阶段')).toContainText('已提交')
  await expect(selection(page, '秋实智能 阶段')).toContainText('意向')
  await page.reload()
  await page.getByLabel('搜索申请').fill('产品经理')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('region', { name: '已提交' })).toContainText('南景集团')
})

test('过期修改收到 409 后自动刷新工作台，保留另一端的新阶段', async ({ page }) => {
  const draft = { ...emptyDraft(), company: '青杉科技' }
  const created = await page.request.post('/api/apps', { data: draft })
  expect(created.ok()).toBeTruthy()
  const { id, version } = await created.json()
  await page.reload()
  const stage = page.getByLabel('青杉科技 切换阶段')
  await expect(stage).toHaveAttribute('title', '切换阶段 · 意向')
  const path = '/api/apps/' + id
  const remote = await page.request.put(path, {
    data: { version, label: '在另一端更新进度', draft: { ...draft, stage: '已提交' } },
  })
  expect(remote.ok()).toBeTruthy()
  const conflict = page.waitForResponse(
    (res) => res.url().endsWith(path) && res.request().method() === 'PUT',
  )
  await stage.click()
  await page.getByRole('menuitem', { name: '面试 / 沟通' }).click()
  expect((await conflict).status()).toBe(409)
  await expect(stage).toHaveAttribute('title', '切换阶段 · 已提交')
  await expect(page.getByRole('region', { name: '已提交' })).toContainText('青杉科技')
})

test('saved filters omit free text and stay local to the account', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('筛选').click()
  await page.getByLabel('搜索申请').fill('个人联系方式')
  await choose(page, '申请类型', '校招')
  await choose(page, '筛选时间', '本周日程')
  await button('保存筛选').click()
  const filter = button('校招 · 本周日程 · 未结束')
  await expect(filter).toBeVisible()
  await page.reload()
  await button('筛选').click()
  await filter.click()
  await expect(page.getByLabel('搜索申请')).toHaveValue('')
  await expect(selection(page, '筛选时间')).toContainText('本周日程')
  await expect(selection(page, '申请类型')).toContainText('校招')
  await page.request.post('/api/logout', { data: {} })
  const response = await page.request.post('/api/register', {
    data: {
      email: 'board-other-' + crypto.randomUUID() + '@example.test',
      password: 'testing-password',
    },
  })
  expect(response.ok()).toBeTruthy()
  await page.reload()
  await button('筛选').click()
  await expect(button('保存筛选')).toBeEnabled()
  await expect(filter).toHaveCount(0)
})

test('表格排序和更改显示列后仍选中原申请', async ({ page }) => {
  for (const company of ['Alpha', 'Beta']) {
    const res = await page.request.post('/api/apps', { data: { ...emptyDraft(), company } })
    expect(res.ok()).toBe(true)
  }
  await page.reload()
  await page.getByRole('radiogroup', { name: '申请视图' }).getByText('表格').click()
  await page.getByLabel('选择 Alpha').check()
  const header = page.getByRole('columnheader', { name: /公司/ })
  await header.click()
  await expect(header).toHaveAttribute('aria-sort', 'ascending')
  await header.click()
  await expect(header).toHaveAttribute('aria-sort', 'descending')
  await expect(page.getByRole('button', { name: /^(Alpha|Beta)$/ }).first()).toHaveText('Beta')
  await page.getByRole('button', { name: '列显示' }).click()
  await page.getByRole('checkbox', { name: '地点', exact: true }).check()
  await page.getByRole('heading', { name: '求职申请' }).click()
  await expect(page.getByLabel('Alpha 地点')).toBeAttached()
  await expect(page.getByLabel('选择 Alpha')).toBeChecked()
  await expect(page.getByLabel('选择 Beta')).not.toBeChecked()
  await expect(page.getByRole('checkbox', { name: '地点', exact: true })).toBeHidden()
  await page.screenshot({ path: test.info().outputPath('table.png') })
})

test('全局搜索进入申请，编辑时 Esc 返回详情，再按一次关闭', async ({ page }) => {
  const res = await page.request.post('/api/apps', {
    data: { ...emptyDraft(), company: '明远数据', role: '数据工程师' },
  })
  expect(res.ok()).toBe(true)
  await page.reload()
  await page.getByRole('button', { name: '全局搜索' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('全部申请关键词').fill('明远')
  await dialog.getByRole('button', { name: /明远数据/ }).click()
  await dialog.getByRole('button', { name: '编辑', exact: true }).click()
  await dialog.getByLabel('岗位').fill('未保存的修改')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveAccessibleName('申请详情')
  await expect(dialog).toContainText('数据工程师')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('同岗重复提醒允许另投，搜索可区分且列表能打开对应申请', async ({ page }) => {
  const initial = { ...emptyDraft(), company: '北源智能', role: '开发', city: '杭州', plan: '春招' }
  await page.request.post('/api/apps', { data: initial })
  await page.reload()
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await b('新增申请').click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('公司 / 申请名称').fill(initial.company)
  await panel.getByLabel('岗位').fill(initial.role)
  await panel.getByLabel('求职计划').fill(initial.plan)
  await expect(panel).toContainText('已有相似申请')
  await panel.getByText('更多信息').click()
  await panel.getByLabel('地点').fill('上海')
  await b('+ 简历版本').click()
  await panel.getByLabel('字段内容 1').fill('开发版')
  await b('另投一次').click()
  await expect(panel).toContainText('开发版')
  await b('关闭').click()
  await page.keyboard.press('Control+k')
  await panel.getByLabel('全部申请关键词').fill(initial.company)
  await expect(panel).toContainText('杭州')
  await expect(panel).toContainText('上海')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 800 })
  await page.getByText('列表', { exact: true }).click()
  await expect(page.locator('.om-list-row')).toHaveCount(2)
  await page.locator('.om-list-row').first().click()
  await expect(panel).toContainText('上海')
})

test('概览区分已获录用和录用阶段，支持按渠道、岗位和筛选查看', async ({ page }) => {
  for (const [i, result] of ['接受 Offer', ''].entries()) {
    const response = await page.request.post('/api/apps', {
      data: {
        ...emptyDraft(),
        company: '公司' + i,
        role: '分析实习生',
        channel: '学校宣讲',
        stage: '录用 / 决策',
        status: result ? 'closed' : 'active',
        result,
      },
    })
    expect(response.ok()).toBeTruthy()
  }
  await page.reload()
  await page.getByRole('button', { name: '投递概览' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('学校宣讲')
  await expect(dialog.locator('.om-totals strong')).toHaveText(['2', '0', '0', '1'])
  await dialog.getByText('当前筛选').click()
  await expect(dialog.locator('.om-totals strong')).toHaveText(['1', '0', '0', '0'])
  await dialog.getByText('按岗位').click()
  await expect(dialog).toContainText('分析实习生')
  await page.screenshot({ path: test.info().outputPath('summary.png') })
})
