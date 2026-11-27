import { AppWindow, Mail, MonitorDot } from 'lucide-react'
import type { ReminderChannel } from '../../shared/types'

// Labels and formatting shared by the reminders card and the reminder panel.

export const CHANNELS: Record<ReminderChannel, { icon: React.ReactNode; name: string }> = {
  email: { icon: <Mail size={13} />, name: 'Email' },
  desktop: { icon: <MonitorDot size={13} />, name: 'Desktop notification' },
  app: { icon: <AppWindow size={13} />, name: 'In-app update' }
}

/** "Mon 14 Dec, 09:00", with the year only when it is not this one. */
export const reminderTime = (at: number): string => {
  const date = new Date(at)
  return date.toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit'
  })
}
