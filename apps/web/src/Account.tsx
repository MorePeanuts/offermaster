import { useState } from 'react'
import { ArrowRight, BellRing, Check, Clock3, LogOut, MailCheck, ShieldCheck } from 'lucide-react'
import type { Workspace } from '@offermaster/contracts'
import { api, messageOf } from './client'

export function Brand() {
  return (
    <div className="brand-name">
      <img src="/mark.svg" alt="" width="31" height="31" />
      OfferMaster
    </div>
  )
}

export function Account({ reload }: { reload: () => Promise<void> }) {
  const [create, setCreate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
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
          onSubmit={async (e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            setBusy(true)
            setError('')
            try {
              await api(create ? 'register' : 'login', {
                email: String(data.get('email')).trim(),
                password: data.get('password'),
              })
              await reload()
            } catch (e) {
              setError(messageOf(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          <h2>{create ? '创建个人账号' : '登录工作台'}</h2>
          <p>
            {create ? '已有账号？' : '第一次使用？'}{' '}
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => {
                setCreate(!create)
                setError('')
              }}
            >
              {create ? '返回登录' : '注册账号'}
            </button>
          </p>
          <label>
            邮箱地址
            <input
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@example.com"
              maxLength={254}
              required
            />
          </label>
          <label>
            密码
            <input
              type="password"
              name="password"
              minLength={8}
              maxLength={128}
              autoComplete={create ? 'new-password' : 'current-password'}
              placeholder="至少 8 位字符"
              required
            />
          </label>
          {error && (
            <div role="alert" className="form-error">
              {error}
            </div>
          )}
          <button className="shell-btn primary" disabled={busy}>
            {busy ? '请稍候…' : create ? '注册并进入' : '登录'} <ArrowRight size={17} />
          </button>
          <span className="smallprint">
            <ShieldCheck size={15} /> 求职数据仅在你的账号下可见
          </span>
        </form>
      </section>
    </main>
  )
}

interface SettingsProps extends Pick<Workspace, 'user' | 'mailMode'> {
  reload: () => Promise<void>
  logout: () => Promise<void>
  notify: (message: string) => void
}
export function Settings({ user, mailMode, reload, logout, notify }: SettingsProps) {
  const [zone, setZone] = useState(user.timezone)
  const [enabled, setEnabled] = useState(user.emailEnabled)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function perform(fn: () => Promise<void>, status?: string) {
    setBusy(true)
    setError('')
    try {
      await fn()
      if (status) notify(status)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }
  const zones = new Set([
    user.timezone,
    'Asia/Shanghai',
    'Asia/Hong_Kong',
    'Asia/Tokyo',
    'UTC',
    ...Intl.supportedValuesOf('timeZone'),
  ])
  return (
    <section className="settings">
      <h1>账号与提醒</h1>
      <div className="stack">
        <div className="shell-row">
          <b>{user.email}</b>
          <button className="shell-btn" disabled={busy} onClick={() => perform(logout)}>
            <LogOut size={15} />
            退出登录
          </button>
        </div>
        <label>
          工作台时区
          <select value={zone} onChange={(e) => setZone(e.target.value)}>
            {[...zones].map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </label>
        <small>日历按此时区显示。仅填写日期的事项，按日程原时区上午 9 点计算提醒。</small>
        <hr />
        <b>邮件提醒</b>
        <small>站内通知始终开启。开启邮件后，关闭网页也能收到已设置的提醒。</small>
        {mailMode === 'preview' && (
          <div className="advisory">
            本机预览模式。验证码和提醒只投递到 Mailpit，默认可在本机 8180
            端口查看，不会发送到真实邮箱。
          </div>
        )}
        {mailMode === 'off' && <div className="advisory">服务器尚未配置邮件服务。</div>}
        {user.verified ? (
          <>
            <div className="shell-row">
              <label className="tick">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                接收邮件提醒
              </label>
              <button
                className="shell-btn"
                disabled={busy || mailMode === 'off'}
                onClick={() => perform(() => api('test-email', {}), '测试邮件已提交')}
              >
                发送测试邮件
              </button>
            </div>
          </>
        ) : (
          <div className="shell-row">
            <input
              className="code"
              placeholder="6 位验证码"
              aria-label="邮箱验证码"
              value={code}
              inputMode="numeric"
              maxLength={6}
              onChange={(e) => setCode(e.target.value)}
            />
            <button
              className="shell-btn"
              disabled={busy || mailMode === 'off'}
              onClick={() => perform(() => api('send-code', {}), '验证码已发送，10 分钟内有效')}
            >
              获取验证码
            </button>
            <button
              className="shell-btn"
              disabled={busy || !/^\d{6}$/.test(code)}
              onClick={() =>
                perform(async () => {
                  await api('verify', { code })
                  await reload()
                }, '邮箱已验证，请选择是否开启提醒')
              }
            >
              验证邮箱
            </button>
          </div>
        )}
        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}
        <div>
          <button
            className="shell-btn primary"
            disabled={busy}
            onClick={() =>
              perform(async () => {
                await api('settings', { timezone: zone, emailEnabled: enabled })
                await reload()
              }, '已保存设置')
            }
          >
            保存设置
          </button>
        </div>
      </div>
    </section>
  )
}
