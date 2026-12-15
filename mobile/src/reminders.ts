import { Capacitor, registerPlugin } from '@capacitor/core'

export interface ReminderRecord {
  id: string
  title: string
  body: string
  at: number
}

interface RemindersPlugin {
  schedule(options: { id?: string; title: string; body?: string; at: number }): Promise<{
    ok: boolean
    id: string
    at: number
  }>
  list(): Promise<{ reminders: ReminderRecord[] }>
  cancel(options: { id: string }): Promise<{ ok: boolean }>
}

const NativeReminders = registerPlugin<RemindersPlugin>('Reminders')

export function remindersSupported(): boolean {
  return Capacitor.getPlatform() === 'android'
}

export async function scheduleReminder(options: {
  id?: string
  title: string
  body?: string
  at: number
}): Promise<{ id: string; at: number }> {
  if (!remindersSupported()) throw new Error('Reminders work in the Android app')
  const result = await NativeReminders.schedule(options)
  return { id: result.id, at: result.at }
}

export async function listReminders(): Promise<ReminderRecord[]> {
  if (!remindersSupported()) return []
  const result = await NativeReminders.list()
  return Array.isArray(result.reminders) ? result.reminders : []
}

export async function cancelReminder(id: string): Promise<void> {
  if (!remindersSupported()) throw new Error('Reminders work in the Android app')
  await NativeReminders.cancel({ id })
}
