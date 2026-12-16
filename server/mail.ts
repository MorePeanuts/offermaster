import nodemailer from 'nodemailer'

export type SendEmail = (to: string, subject: string, text: string) => Promise<void>

// A code accepted by Mailpit is not proof of ownership on a live relay.
export function mailMode(send?: SendEmail) {
  return !send ? 'off' : process.env.SMTP_HOST === 'mailpit' ? 'preview' : 'external'
}

export function smtp(): SendEmail | undefined {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass, SMTP_FROM: from } = process.env
  if (!host || !from) return
  const transport = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    requireTLS: Boolean(user) && process.env.SMTP_SECURE !== 'true',
    auth: user ? { user, pass } : undefined,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
  })
  return async (to, subject, text) => {
    await transport.sendMail({ from, to, subject, text })
  }
}
