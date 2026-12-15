import { Capacitor, registerPlugin } from '@capacitor/core'

export interface PhoneNode {
  id: string
  depth: number
  className: string
  text: string
  description: string
  hint: string
  viewId: string
  clickable: boolean
  editable: boolean
  scrollable: boolean
  checkable: boolean
  checked: boolean
  selected: boolean
  focused: boolean
  enabled: boolean
  bounds: { x: number; y: number; width: number; height: number }
}

export interface PhoneSnapshot {
  ok: boolean
  packageName: string
  appLabel: string
  nodes: PhoneNode[]
  truncated?: boolean
  error?: string
}

export interface PhoneStatus {
  supported: boolean
  enabled: boolean
  listed: boolean
}

export interface PhoneNotification {
  packageName: string
  app: string
  title: string
  text: string
  time: number
  ongoing: boolean
}

export interface NotificationAccessStatus {
  enabled: boolean
  listed: boolean
}

interface PhoneControlPlugin {
  status(): Promise<PhoneStatus>
  openSettings(): Promise<void>
  snapshot(options: { maxElements?: number; maxDepth?: number }): Promise<PhoneSnapshot>
  action(options: {
    id?: string
    action: string
    text?: string
  }): Promise<{ ok: boolean; action: string }>
  openApp(options: { query: string }): Promise<{
    ok: boolean
    packageName?: string
    label?: string
    url?: string
  }>
  currentApp(): Promise<{ ok: boolean; packageName?: string; appLabel?: string }>
  notificationStatus(): Promise<NotificationAccessStatus>
  openNotificationSettings(): Promise<void>
  notifications(): Promise<{ notifications: PhoneNotification[] }>
  system(options: {
    action: string
    hour?: number
    minute?: number
    label?: string
    title?: string
    beginMs?: number
    endMs?: number
    location?: string
    notes?: string
    number?: string
    text?: string
  }): Promise<{ ok: boolean; action: string }>
}

const NativePhone = registerPlugin<PhoneControlPlugin>('PhoneControl')

export function phoneControlAvailable(): boolean {
  return Capacitor.getPlatform() === 'android'
}

function unavailable(): never {
  throw new Error(
    'Phone control works in the Android app. Install the APK and enable Accessibility access.'
  )
}

export async function phoneStatus(): Promise<PhoneStatus> {
  if (!phoneControlAvailable()) return { supported: false, enabled: false, listed: false }
  return NativePhone.status()
}

export async function openPhoneAccessibilitySettings(): Promise<void> {
  if (!phoneControlAvailable()) unavailable()
  await NativePhone.openSettings()
}

export async function phoneSnapshot(
  maxElements = 220,
  maxDepth = 8
): Promise<PhoneSnapshot> {
  if (!phoneControlAvailable()) unavailable()
  try {
    return await NativePhone.snapshot({ maxElements, maxDepth })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/accessibility|phone control is off|not enabled/i.test(message)) {
      return {
        ok: false,
        packageName: '',
        appLabel: '',
        nodes: [],
        error:
          'Phone control is off. Enable Assistant in Android Settings → Accessibility, then try again.'
      }
    }
    throw error
  }
}

export async function phoneAction(
  action: string,
  id = '',
  text = ''
): Promise<{ ok: boolean; action: string }> {
  if (!phoneControlAvailable()) unavailable()
  return NativePhone.action({ action, id, text })
}

export async function openPhoneApp(query: string): Promise<{
  ok: boolean
  packageName?: string
  label?: string
  url?: string
}> {
  if (!phoneControlAvailable()) unavailable()
  return NativePhone.openApp({ query })
}

export async function currentPhoneApp(): Promise<{
  ok: boolean
  packageName?: string
  appLabel?: string
}> {
  if (!phoneControlAvailable()) unavailable()
  return NativePhone.currentApp()
}

export async function phoneNotificationStatus(): Promise<NotificationAccessStatus> {
  if (!phoneControlAvailable()) return { enabled: false, listed: false }
  return NativePhone.notificationStatus()
}

export async function openPhoneNotificationSettings(): Promise<void> {
  if (!phoneControlAvailable()) unavailable()
  await NativePhone.openNotificationSettings()
}

export async function phoneNotifications(): Promise<PhoneNotification[]> {
  if (!phoneControlAvailable()) unavailable()
  const result = await NativePhone.notifications()
  return Array.isArray(result.notifications) ? result.notifications : []
}

export async function phoneSystemAction(options: {
  action: string
  hour?: number
  minute?: number
  label?: string
  title?: string
  beginMs?: number
  endMs?: number
  location?: string
  notes?: string
  number?: string
  text?: string
}): Promise<{ ok: boolean; action: string }> {
  if (!phoneControlAvailable()) unavailable()
  return NativePhone.system(options)
}

export function formatPhoneNotifications(
  notifications: PhoneNotification[],
  locale: 'ru' | 'en'
): string {
  if (!notifications.length) {
    return locale === 'en' ? 'There are no active notifications.' : 'Активных уведомлений нет.'
  }
  return notifications
    .slice(0, 40)
    .map((item) => {
      const time = new Date(item.time).toLocaleTimeString(locale === 'en' ? 'en-US' : 'ru-RU', {
        hour: '2-digit',
        minute: '2-digit'
      })
      const title = item.title || item.app
      const body = item.text ? `: ${item.text.replace(/\s+/g, ' ').slice(0, 240)}` : ''
      return `- [${item.app}] ${time}${item.ongoing ? ' (ongoing)' : ''} — ${title}${body}`
    })
    .join('\n')
}

export function formatPhoneSnapshot(snapshot: PhoneSnapshot): string {
  if (!snapshot.ok) return snapshot.error || 'Could not read the phone screen.'
  const lines: string[] = []
  lines.push(`App: ${snapshot.appLabel || snapshot.packageName || 'unknown'}`)
  if (snapshot.truncated) lines.push('Screen tree truncated; scroll or reduce the count.')
  for (const node of snapshot.nodes) {
    const label = node.text || node.description || node.hint
    const flags: string[] = []
    if (node.className) flags.push(node.className)
    if (node.viewId) flags.push(`id=${node.viewId}`)
    if (node.clickable) flags.push('click')
    if (node.editable) flags.push('edit')
    if (node.scrollable) flags.push('scroll')
    if (node.checkable) flags.push(node.checked ? 'checked' : 'checkable')
    if (!node.enabled) flags.push('disabled')
    const prefix = '  '.repeat(Math.min(node.depth, 12))
    lines.push(
      `${prefix}${node.id}${flags.length ? ` [${flags.join(',')}]` : ''}${
        label ? ` ${JSON.stringify(label.slice(0, 240))}` : ''
      }`
    )
  }
  if (!snapshot.nodes.length) lines.push('The screen exposes no readable nodes.')
  return lines.join('\n')
}
