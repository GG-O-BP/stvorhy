import { test } from 'node:test'
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { parseSync, Visitor } from 'rolldown/utils'
import { messages } from '../src/i18n/messages.ts'
import { choose, detect, format, notice, noticeText, term, takeCount, ui } from '../src/i18n/index.ts'
import { songTitle, takeTitle } from '../src/i18n/display.ts'
import { csvHeader } from '../src/i18n/csv.ts'
import { drills, drillIndex } from '../src/audio/exercises.ts'
import { techniques, fullLabel, describe } from '../src/audio/core.ts'
import { movieSettings } from '../src/charts/movie.ts'
import type { Studio } from '../src/studio.ts'

test('system languages are matched in order and unsupported lists fall back to Korean', () => {
  assert.equal(detect(['de', 'JA-jp', 'en-US']), 'ja')
  assert.equal(detect(['en_Latn_US', 'ko']), 'en')
  assert.equal(detect(['ko-KR', 'ja']), 'ko')
  assert.equal(detect(['enochian', 'zh-TW']), 'ko')
  assert.equal(detect([]), 'ko')
})

test('all catalog entries have both translations and preserve arguments', () => {
  for (const [key, pair] of Object.entries(messages)) {
    for (const text of pair) {
      assert.ok(text.trim(), key)
      assert.equal(text.split('{}').length, key.split('{}').length, key)
      assert.doesNotMatch(text.replace(/숲이|러브/g, ''), /[가-힣]/, key)
    }
  }
  for (const code of ['ko', 'ja', 'en'] as const) {
    const manifest = JSON.parse(
      readFileSync('public/app' + (code === 'ko' ? '' : '.' + code) + '.webmanifest', 'utf8'),
    )
    assert.equal(manifest.lang.split('-')[0], code)
    assert.ok(manifest.name.includes(ui('스토보리', code)))
    if (code === 'ko') continue
    for (const key of [...techniques, ...drills.flatMap((d) => [d.name, d.guide])])
      assert.notEqual(term(key, code), key)
  }
})

test('messages are localized at display time and user values stay intact', () => {
  const goal = '가이드 {} · 日本語 $&'
  const msg = notice('과제 · {} · {}회', goal, 2)
  choose('ja')
  assert.equal(noticeText(msg), '課題 · ' + goal + ' · 2回')
  choose('en')
  assert.equal(noticeText(msg), 'Assignment · ' + goal + ' · ×2')
  assert.deepEqual([takeCount(0), takeCount(1), takeCount(2)], ['0 takes', '1 take', '2 takes'])
  assert.equal(format('{}음', 4), 'Note 4')
  assert.equal(term('constructor'), 'constructor')
  assert.equal(fullLabel(undefined, [], term), '—')
  assert.doesNotMatch(describe(undefined, [], term), /[가-힣]/)
  choose('ko')
})

test('same-named user songs keep their title and never inherit drill scoring', () => {
  choose('ja')
  const user = { kind: '내 파일', name: '비브라토', uid: 'file-id' }
  assert.equal(drillIndex(user), -1)
  assert.equal(songTitle(user), '비브라토')
  assert.equal(takeTitle({ title: user.name }), user.name)
  assert.equal(takeTitle({ title: '자유 연습', kind: user.kind }), '자유 연습')
  assert.equal(takeTitle({ title: '자유 연습', kind: '자유 연습' }), '自由練習')
  assert.equal(takeTitle({ title: '롱톤', source: 'exercise-3-60-84-1-440' }), 'ロングトーン')
  assert.equal(drillIndex({ kind: '트레이닝', name: user.name }), 5)
  choose('ko')
})

test('video legends are frozen per export, and changing locale invalidates cached labels', () => {
  const s = {
    song: { student: { start: 0.25 } },
    zoom: 4,
    demo: true,
    prefs: { a4: 440 },
    coach: { book: {}, naming: 0 },
  } as unknown as Studio
  choose('ja')
  const first = movieSettings(s)
  choose('en')
  const next = movieSettings(s)
  assert.equal(first.voiceLabel, 'デモ')
  assert.equal(first.guideLabel, 'ガイド')
  assert.equal(next.voiceLabel, 'Demo')
  assert.equal(next.guideLabel, 'Guide')
  assert.equal(next.start, first.start)
  choose('ko')
})

test('CSV headings keep column order, units and the opt-in legacy schema', () => {
  const schema = 'time_s,f0_Hz,F1_Hz'
  for (const [lang, expected] of [
    ['en', 'Time (s),Fundamental frequency (Hz),F1 (Hz)'],
    ['ja', '時刻（秒）,基本周波数（Hz）,F1 (Hz)'],
    ['ko', '시각 (초),기본 주파수 (Hz),F1 (Hz)'],
  ] as const) {
    choose(lang)
    assert.equal(csvHeader(schema, false), expected)
    assert.equal(csvHeader(schema, true), schema)
  }
})

test('built-in sources follow the display language and preserve the editable title', () => {
  choose('en')
  for (const [source, title] of [
    ['ear-선율 기억-60-64', '청음 · 선율 기억'],
    ['group-1-0', '나눠 부르기 · C4 → E4'],
    ['drone-{}', '힌두스타니 · 부팔리 · 상행과 하행'],
    ['sight-{}', '시창 22 · C 4/4 · 소프라노'],
    ['VocalSet-1.2/f1_long_straight_a.wav', '소프라노 · 아 · 롱톤과 강약 · 곧은 소리'],
    ['fleurs-1', '영어 · 미국 · 낭독'],
  ])
    assert.doesNotMatch(takeTitle({ source, title }), /[가-힣]/)
  assert.equal(
    takeTitle({ source: 'reading-123', title: '낭독 · 내 연습 · 목표.wav' }),
    'Recitation · 내 연습 · 목표.wav',
  )
  choose('ko')
})

test('UI text, accessibility attributes, errors and notifications have translation coverage', () => {
  const missing: string[] = []
  for (const file of globSync('src/**/*.{ts,tsx}')) {
    const { program } = parseSync(file, readFileSync(file, 'utf8'))
    function flag(value: unknown, literal = false) {
      if (
        typeof value === 'string' &&
        /[가-힣]/.test(value) &&
        (literal || !Object.hasOwn(messages, value))
      ) {
        missing.push(file + ' ' + value)
      }
    }
    new Visitor({
      JSXText(node) {
        flag(node.value, true)
      },
      JSXAttribute(node) {
        if (
          node.name.type === 'JSXIdentifier' &&
          ['aria-label', 'alt', 'title', 'placeholder'].includes(node.name.name) &&
          node.value?.type === 'Literal'
        )
          flag(node.value.value, true)
      },
      CallExpression(node) {
        const callee = node.callee
        if (
          (callee.type === 'Identifier' && ['Error', 'term', 'alert', 'confirm'].includes(callee.name)) ||
          (callee.type === 'MemberExpression' &&
            callee.property.type === 'Identifier' &&
            callee.property.name === 'notify')
        ) {
          const arg = node.arguments[0]
          if (arg?.type === 'Literal') flag(arg.value)
        }
      },
    }).visit(program)
  }
  assert.deepEqual(missing, [])
})
