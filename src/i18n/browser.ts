import { locale, subscribe, ui } from './index.ts'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { androidApp } from '../audio/android.ts'

function documentLanguage() {
  document.documentElement.lang = locale
  document.documentElement.dir = 'ltr'
  document.title = locale === 'en' ? 'Stvorhy' : ui('스토보리') + ' · Stvorhy'
  document
    .querySelector('meta[name=description]')
    ?.setAttribute('content', ui('내 목소리와 가이드를 함께 보고 듣는 보컬 트레이닝 스튜디오'))
  document
    .querySelector('link[rel=manifest]')
    ?.setAttribute('href', locale === 'ko' ? '/app.webmanifest' : '/app.' + locale + '.webmanifest')
  if (isTauri() && !androidApp) void getCurrentWindow().setTitle(document.title).catch(console.warn)
}
export function bindDocumentLanguage() {
  documentLanguage()
  subscribe(documentLanguage)
}
