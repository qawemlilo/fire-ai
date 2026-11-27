import nodemailer from 'nodemailer'
import { getSecret } from '../store/secrets'
import { emailRoute, getSettings } from '../store/settings'

// Outgoing mail through the user's own mail server (Settings > Email reminders). Used only to
// send the user their reminders; the assistant's email tools go through Gmail instead.

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[?::1\]?)$/i

/** Sends a plain-text message from and to the addresses in the settings. */
export async function sendEmail(subject: string, text: string): Promise<void> {
  const route = emailRoute()
  if (!route) {
    throw new Error('Email is not set up. Add the mail server in Settings > Email reminders.')
  }
  const { smtpHost: host, smtpPort: port, smtpUser: user } = getSettings()
  const transport = nodemailer.createTransport({
    host,
    port,
    // Port 465 speaks TLS from the first byte. Elsewhere the connection must upgrade before
    // the password is sent, except to a test server on this machine.
    secure: port === 465,
    requireTLS: port !== 465 && !LOCAL_HOST.test(host),
    ...(user ? { auth: { user, pass: getSecret('smtp.password') ?? '' } } : {}),
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000
  })
  try {
    await transport.sendMail({
      from: { name: 'FireAI', address: route.from },
      to: route.to,
      subject: subject.replace(/\s+/g, ' ').slice(0, 200),
      text
    })
  } finally {
    transport.close()
  }
}
