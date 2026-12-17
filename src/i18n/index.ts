import type { messages as translations } from './messages.ts'

// The Korean source is also the existing wire value for some enums. Never use
// a translated label as an ID, a select value, or a key in a lesson backup.
export const languages = { ko: '한국어', ja: '日本語', en: 'English' } as const
export type Language = keyof typeof languages
export type Preference = Language | 'auto'
export type Key = keyof typeof translations
const storageKey = 'stvorhy-ui-language'
export function detect(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const code = tag.toLowerCase().split(/[-_]/)[0]
    if (code === 'ko' || code === 'ja' || code === 'en') return code
  }
  return 'ko'
}
function read(): Preference {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === 'ko' || saved === 'ja' || saved === 'en') return saved
  } catch {
    // Private windows may still use the in-memory setting.
  }
  return 'auto'
}
let systemLanguages: string[] | undefined
export function systemChanged(tags: string) {
  systemLanguages = tags.split(',')
  followSystem()
}
function resolve(pref: Preference) {
  if (pref !== 'auto') return pref
  if (typeof window === 'undefined') return 'ko'
  return detect(systemLanguages ?? (navigator.languages?.length ? navigator.languages : [navigator.language]))
}
export let preference = read()
export let locale = resolve(preference)
// Korean labels are the source keys. The browser waits for other languages
// before rendering them. Node callers can look up any locale immediately.
let messages: typeof translations | undefined
export async function prepareTranslations() {
  if (!messages) messages = (await import('./messages.ts')).messages
}
if (!import.meta.env?.MODE) await prepareTranslations()
const listeners = new Set<() => void>()
export const snapshot = () => preference + '/' + locale
export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
let request = 0
let loadingChoice = false
async function change(next: Preference, save = false) {
  const id = ++request
  loadingChoice = resolve(next) !== 'ko' && !messages
  if (loadingChoice) {
    try {
      await prepareTranslations()
    } catch (error) {
      if (id !== request) return true
      throw error
    } finally {
      if (id === request) loadingChoice = false
    }
    // A later choice or a storage event in another tab takes precedence.
    if (id !== request) return true
  }
  const before = snapshot()
  preference = next
  locale = resolve(next)
  if (snapshot() !== before) listeners.forEach((fn) => fn())
  if (!save) return true
  try {
    localStorage.setItem(storageKey, next)
    return true
  } catch {
    return false
  }
}
export function choose(next: Preference) {
  return change(next, true)
}
function followSystem() {
  if (!loadingChoice && preference === 'auto') void change('auto').catch(() => {})
}
export function watchLanguage() {
  window.addEventListener('languagechange', followSystem)
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey || event.key == null) void change(read()).catch(() => {})
  })
  if (locale === 'ko') return
  return prepareTranslations().then(
    () => true,
    () => {
      if (locale === 'ko') return true
      // Keep the saved preference intact. A later selection can retry.
      preference = locale = 'ko'
      return false
    },
  )
}

// Simple lookups also run inside chart renders. No parsing, network, or
// suspension on the recording path. Arguments are inserted as plain text.
export function ui(key: Key, lang: Language = locale): string {
  return lang === 'ko' ? key : (messages?.[key]?.[lang === 'en' ? 0 : 1] ?? key)
}
export function term(key: string | undefined | null, lang: Language = locale): string {
  if (!key || lang === 'ko' || !messages) return key ?? ''
  return Object.hasOwn(messages, key) ? ui(key as Key, lang) : key
}
type Params<S extends string> = S extends `${string}{}${infer R}` ? [string | number, ...Params<R>] : []
function interpolate(key: Key, values: readonly (string | number)[]) {
  let index = 0
  return ui(key).replace(/\{\}/g, () => String(values[index++]))
}
export function format<K extends Key>(key: K, ...values: Params<K>) {
  return interpolate(key, values)
}
// Queue translatable notices as data so open dialogs and background results
// follow the current locale without translating names or user-entered goals.
export type Notice = string | { key: Key; args: (number | string)[] }
export function notice<K extends Key>(key: K, ...args: Params<K>): Notice {
  return { key, args }
}
export function noticeText(message: Notice) {
  if (typeof message !== 'string') return interpolate(message.key, message.args)
  const suffix = ' 모델을 찾지 못했습니다.'
  return message.endsWith(suffix)
    ? format('{} 모델을 찾지 못했습니다.', message.slice(0, -suffix.length))
    : term(message)
}
export function takeCount(n: number) {
  return n === 1 ? ui('1개 녹음') : format('{}개 녹음', n)
}
export function profileName(name: string) {
  return name === '내 연습' ? ui('내 연습') : name
}
export function calendar(value: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return value
  const day = new Date(value + 'T12:00:00')
  return Number.isNaN(day.getTime()) ? value : day.toLocaleDateString(locale)
}

export function localDay(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
