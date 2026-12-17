import { fillPicker } from './controls'
import { expect, test } from '@playwright/test'
import { DateTime } from 'luxon'
import { emptyDraft, stages, type Activity, type Workspace } from '@offermaster/contracts'

test('同公司两岗位，面试与补测并行，改期和撤销保留另一岗位及提醒', async ({ page }, info) => {
  const snap = async (name: string) =>
    page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' })
  const widthOK = async () =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy()
  await page.goto('/')
  await expect(page.getByText('登录工作台')).toBeVisible()
  await snap('access')
  const response = await page.request.post('/api/register', {
    data: { email: 'demo-' + crypto.randomUUID() + '@example.test', password: 'testing-password' },
  })
  expect(response.ok()).toBe(true)
  const at = DateTime.now().setZone('Asia/Shanghai').plus({ days: 2 }).startOf('day')
  const event: Activity = {
    id: crypto.randomUUID(),
    kind: 'event',
    title: '技术二面',
    start: at.plus({ hours: 14 }).toUTC().toISO()!,
    dateOnly: false,
    timezone: 'Asia/Shanghai',
    status: 'pending',
    url: '',
    note: '',
    reminders: [60],
  }
  const exam: Activity = {
    ...event,
    id: crypto.randomUUID(),
    kind: 'window',
    title: '在线补测',
    start: at.minus({ days: 2 }).toUTC().toISO()!,
    end: at.minus({ hours: 6 }).toUTC().toISO()!,
    duration: 90,
  }
  const names = [
    '云图智能',
    '星屿科技',
    '知行教育',
    '星屿科技',
    '禾木网络',
    '拾光数据',
    '青柠互联',
    '瀚海科技',
    '南川研究院',
    '映山出行',
    '北辰科技',
    '观澜信息',
    '蓝湾汽车',
    '桥木设计',
    '巡星集团',
  ]
  const items = names.map((company, i) => ({
    ...emptyDraft(),
    company,
    stage: stages[i % 5],
    role: ['产品运营', '产品经理', '策略分析', '数据分析实习生', '后端开发'][i % 5],
    type: i === 3 ? '实习' : '校招',
    step: ['准备简历', '网申', '笔试', '业务面', '谈薪'][i % 5],
    waiting: i % 5 === 1 ? '等待反馈' : '',
    activities:
      i === 3
        ? [event, exam]
        : i % 5 === 2
          ? [{ ...event, id: crypto.randomUUID(), title: '在线笔试' }]
          : [],
  }))
  for (const data of items) {
    const res = await page.request.post('/api/apps', { data })
    expect(res.ok()).toBe(true)
  }
  await page.reload()
  await expect(page.getByRole('article')).toHaveCount(15)
  const card = page
    .getByRole('article')
    .filter({ hasText: '星屿科技' })
    .filter({ hasText: '数据分析实习生' })
  await expect(card).toContainText('16:30 最晚开始')
  await expect(card).toContainText('+1')
  await widthOK()
  await snap('board')
  await card.getByText('星屿科技').click()
  const detail = page.getByRole('dialog', { name: '申请详情' })
  await detail.getByRole('button', { name: /技术二面/ }).click()
  await fillPicker(page, '开始时间', '16:00')
  await page.getByRole('button', { name: '保存日程' }).click()
  await expect(detail).toContainText('16:00')
  const workspace = async (): Promise<Workspace> =>
    (await page.request.get('/api/workspace')).json()
  const changed = (await workspace()).apps.find(
    (a) => a.role === '数据分析实习生' && a.company === '星屿科技',
  )!
  expect(changed.activities[0].start).toBe(at.plus({ hours: 16 }).toUTC().toISO())
  expect(changed.activities[1]).toEqual(exam)
  await detail.getByText('撤销上次修改').click()
  await page.getByRole('dialog', { name: '恢复历史版本' }).getByText('确认恢复').click()
  await expect(detail).toContainText('14:00')
  const data = await workspace()
  expect(data.apps.find((a) => a.id === changed.id)?.activities).toEqual([event, exam])
  expect(data.apps.find((a) => a.company === '星屿科技' && a.role === '产品经理')?.version).toBe(1)
  await detail.getByRole('button', { name: '关闭', exact: true }).click()
  await page.setViewportSize({ width: 375, height: 810 })
  await widthOK()
  const search = page.getByLabel('搜索申请')
  expect((await search.boundingBox())?.width).toBeGreaterThan(130)
  await expect(page.getByRole('status', { name: '操作反馈' })).toHaveCount(0)
  await snap('mobile')
  await page.getByText('工作台', { exact: true }).click()
  await widthOK()
  await snap('agenda')
  await page.getByRole('menuitem', { name: '日历', exact: true }).click()
  await widthOK()
  await snap('calendar')
})
