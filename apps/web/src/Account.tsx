import { Alert, Button, Card, Divider, Input, Switch } from 'antd'
import { ZoneSelect } from './controls'
import { useState } from 'react'
import { ArrowRight, BellRing, Check, Clock3, LogOut, MailCheck, ShieldCheck } from 'lucide-react'
import type { Workspace } from '@offermaster/contracts'
import { api, messageOf } from './client'
import { useLogout, useWorkspaceMutation } from './queries'

export function Brand() {
  return (
    <div className="brand-name">
      <img src="/mark.svg" alt="" width="31" height="31" />
      OfferMaster
    </div>
  )
}

export function Account() {
  const [create, setCreate] = useState(false)
  const auth = useWorkspaceMutation(create ? api.register : api.login)
  const busy = auth.isPending
  const error = auth.error && messageOf(auth.error)
  return (
    <main className="welcome">
      <div className="welcome-intro">
        <Brand />
        <section>
          <small>我的求职工作台</small>
          <h1>
            每一次投递，
            <br />
            都知道下一步。
          </h1>
          <p>把分散的求职进度、笔试和面试安排，收在一起。</p>
          <div className="intro-agenda">
            <div className="intro-agenda-title">
              今日安排 <span>示例</span>
            </div>
            <div>
              <i>
                <Check size={17} />
              </i>
              <time>09:30</time>提交作品集
            </div>
            <div>
              <i>
                <Clock3 size={16} />
              </i>
              <time>14:00</time>产品设计 · 二面 <BellRing size={16} />
            </div>
            <div>
              <i>
                <MailCheck size={17} />
              </i>
              <time>17:00</time>确认笔试邀请
            </div>
          </div>
        </section>
      </div>
      <section className="access">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            auth.mutate({
              email: String(data.get('email')).trim(),
              password: String(data.get('password')),
            })
          }}
        >
          <h2>{create ? '创建个人账号' : '登录工作台'}</h2>
          <p>
            {create ? '已有账号？' : '第一次使用？'}{' '}
            <Button
              htmlType="button"
              type="link"
              disabled={busy}
              onClick={() => {
                setCreate(!create)
                auth.reset()
              }}
            >
              {create ? '返回登录' : '注册账号'}
            </Button>
          </p>
          <label>
            邮箱地址
            <Input
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@example.com"
              maxLength={254}
              required
            />
          </label>
          <label htmlFor="account-password">
            密码
            <Input.Password
              id="account-password"
              name="password"
              minLength={8}
              maxLength={128}
              autoComplete={create ? 'new-password' : 'current-password'}
              placeholder="至少 8 位字符"
              required
            />
          </label>
          {error && <Alert type="error" title={error} showIcon />}
          <Button type="primary" htmlType="submit" size="large" disabled={busy}>
            {busy ? '请稍候…' : create ? '注册并进入' : '登录'} <ArrowRight size={17} />
          </Button>
          <span className="smallprint">
            <ShieldCheck size={15} /> 求职数据仅在你的账号下可见
          </span>
        </form>
      </section>
    </main>
  )
}

interface SettingsProps extends Pick<Workspace, 'user' | 'mailMode'> {
  notify: (message: string) => void
}
export function Settings({ user, mailMode, notify }: SettingsProps) {
  const [zone, setZone] = useState(user.timezone)
  const [enabled, setEnabled] = useState(user.emailEnabled)
  const [code, setCode] = useState('')
  const logout = useLogout()
  const settings = useWorkspaceMutation((action: 'send' | 'test' | 'verify' | 'save') => {
    switch (action) {
      case 'send':
        return api.sendCode()
      case 'test':
        return api.testEmail()
      case 'verify':
        return api.verify({ code })
      case 'save':
        return api.settings({ timezone: zone, emailEnabled: enabled })
    }
  })
  const busy = settings.isPending || logout.isPending
  const error = settings.error || logout.error
  const perform = (action: Parameters<typeof settings.mutate>[0], status: string) => {
    logout.reset()
    settings.mutate(action, { onSuccess: () => notify(status) })
  }
  return (
    <section className="settings">
      <h1>账号与提醒</h1>
      <Card>
        <div className="stack">
          <div className="shell-row">
            <b>{user.email}</b>
            <Button
              disabled={busy}
              onClick={() => {
                settings.reset()
                logout.mutate()
              }}
            >
              <LogOut size={15} />
              退出登录
            </Button>
          </div>
          <label>
            工作台时区
            <ZoneSelect label="工作台时区" value={zone} onChange={setZone} />
          </label>
          <small>日历按此时区显示。仅填写日期的事项，按日程原时区上午 9 点计算提醒。</small>
          <Divider style={{ margin: 0 }} />
          <b>邮件提醒</b>
          <small>站内通知始终开启。开启邮件后，关闭网页也能收到已设置的提醒。</small>
          {mailMode === 'preview' && (
            <Alert
              showIcon
              type="warning"
              title="本机预览模式。验证码和提醒只投递到 Mailpit，默认可在本机 8180 端口查看，不会发送到真实邮箱。"
            />
          )}
          {mailMode === 'off' && <Alert type="warning" showIcon title="服务器尚未配置邮件服务。" />}
          {user.verified ? (
            <>
              <div className="shell-row">
                <div className="tick">
                  <Switch
                    id="mail-enabled"
                    aria-label="接收邮件提醒"
                    checked={enabled}
                    onChange={setEnabled}
                  />
                  <label htmlFor="mail-enabled">接收邮件提醒</label>
                </div>
                <Button
                  disabled={busy || mailMode === 'off'}
                  onClick={() => perform('test', '测试邮件已提交')}
                >
                  发送测试邮件
                </Button>
              </div>
            </>
          ) : (
            <div className="shell-row">
              <Input
                className="code"
                placeholder="6 位验证码"
                aria-label="邮箱验证码"
                value={code}
                inputMode="numeric"
                maxLength={6}
                onChange={(e) => setCode(e.target.value)}
              />
              <Button
                disabled={busy || mailMode === 'off'}
                onClick={() => perform('send', '验证码已发送，10 分钟内有效')}
              >
                获取验证码
              </Button>
              <Button
                disabled={busy || !/^\d{6}$/.test(code)}
                onClick={() => perform('verify', '邮箱已验证，请选择是否开启提醒')}
              >
                验证邮箱
              </Button>
            </div>
          )}
          {error && <Alert type="error" title={messageOf(error)} showIcon />}
          <div>
            <Button type="primary" disabled={busy} onClick={() => perform('save', '已保存设置')}>
              保存设置
            </Button>
          </div>
        </div>
      </Card>
    </section>
  )
}
