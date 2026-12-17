import { test, expect, type APIRequestContext } from '@playwright/test'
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
