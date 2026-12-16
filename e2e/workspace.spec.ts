import { test, expect, type APIRequestContext } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { emptyDraft, type Workspace } from '@offermaster/contracts'

const mailBase = process.env.MAILPIT_URL || 'http://127.0.0.1:8180'
const password = 'testing-password'
const account = () => 'qa-' + crypto.randomUUID() + '@example.test'
async function latestMail(request: APIRequestContext, email: string, subject: string) {
  let messageId = ''
  await expect
    .poll(
      async () => {
        const inbox = await (await request.get(mailBase + '/api/v1/messages')).json()
        type Message = { To: { Address: string }[]; Subject: string; ID: string }
        const match = inbox.messages.find(
          (m: Message) => m.To.some((t) => t.Address === email) && m.Subject === subject,
        )
        messageId = match?.ID
        return !!messageId
      },
      { timeout: 15000 },
    )
    .toBe(true)
  const content = await (await request.get(mailBase + '/api/v1/message/' + messageId)).json()
  return String(content.Text)
}

test('注册、邮箱验证、关闭网页后 SMTP 提醒、登录和站内已读', async ({ page, context }) => {
  const email = account()
  await page.goto('/')
  await page.getByText('注册账号', { exact: true }).click()
  await page.getByLabel('邮箱地址').fill(email)
  await page.getByLabel('密码').fill(password)
  await page.getByText('注册并进入').click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await expect(page.getByText(/本机预览模式/)).toBeVisible()
  await page.getByText('获取验证码').click()
  const emailCode = await latestMail(context.request, email, 'OfferMaster 邮箱验证码')
  const code = emailCode.match(/\d{6}/)?.[0]
  expect(code).toBeTruthy()
  await page.getByLabel('邮箱验证码').fill(code!)
  await page.getByRole('button', { name: '验证邮箱', exact: true }).click()
  const emailSwitch = page.getByRole('switch', { name: '接收邮件提醒' })
  await emailSwitch.click()
  await expect(emailSwitch).toBeChecked()
  await page.getByText('保存设置').click()
  await expect(page.getByText('已保存设置')).toBeVisible()
  await page.close()
  const event = {
    id: crypto.randomUUID(),
    kind: 'event',
    title: '线下终面',
    start: new Date(Date.now() + 30 * 60000).toISOString(),
    note: '',
    url: '',
    status: 'pending',
    dateOnly: false,
    timezone: 'Asia/Shanghai',
    reminders: [1440, 60],
  }
  const res = await context.request.post('/api/apps', {
    data: { ...emptyDraft(), company: '南枝科技', activities: [event] },
  })
  expect(res.ok()).toBeTruthy()
  const mail = await latestMail(context.request, email, 'OfferMaster 求职日程提醒')
  expect(mail).toContain('线下终面')
  expect(mail).toContain('南枝科技')
  const next = await context.newPage()
  await next.goto('/')
  await next.getByLabel('通知中心').click()
  await expect(next.getByRole('dialog')).toContainText('未读 1 条')
  await next.getByText('全部标为已读').click()
  await expect(next.getByRole('dialog')).toContainText('未读 0 条')
  await next.keyboard.press('Escape')
  await next.getByRole('menuitem', { name: '设置', exact: true }).click()
  await next.getByText('退出登录').click()
  await next.getByLabel('邮箱地址').fill(email)
  await next.getByLabel('密码').fill(password)
  await next.getByRole('button', { name: '登录', exact: true }).click()
  await expect(next.getByText('南枝科技', { exact: true })).toBeVisible()
  const data: Workspace = await (await context.request.get('/api/workspace')).json()
  expect(data.notices).toMatchObject([{ read: true }])
  expect(data.user.emailEnabled).toBe(true)
})

test('从 Excel 粘贴、检查重复行、下载 CSV 并撤销', async ({ page }) => {
  const response = await page.request.post('/api/register', {
    data: { email: account(), password },
  })
  expect(response.ok()).toBeTruthy()
  await page.goto('/')
  await page.getByText('从表格粘贴').click()
  const dialog = page.getByRole('dialog')
  await dialog
    .getByRole('textbox')
    .fill(
      '公司\t岗位\t进度\t批次\n林海\t数据\t二面\t春招\n林海\t数据\t二面\t春招\n林海\t研发\t笔试\t秋招',
    )
  await dialog.getByText('预览导入').click()
  await expect(dialog).toContainText('重复，跳过')
  await dialog.getByText('确认导入 2 条').click()
  await expect(page.getByRole('article')).toHaveCount(2)
  const file = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const csv = await readFile(await (await file).path(), 'utf8')
  expect(csv).toContain('春招')
  expect(csv).toContain('秋招')
  await page.getByRole('button', { name: '导入', exact: true }).click()
  await dialog.getByText(/已导入的批次/).click()
  await dialog.getByText('撤销该批次').click()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog.getByText('撤销该批次')).toBeVisible()
  await dialog.getByText('撤销该批次').click()
  await page.getByRole('button', { name: '确认撤销' }).click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('从第一份申请开始')).toBeVisible()
})
