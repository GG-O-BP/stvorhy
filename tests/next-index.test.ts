import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { guideSearch } from '../src/coach/next/guideLink.ts'
import { catalog, groups } from '../src/coach/tools/catalog.ts'
import { activities, activityById, revised, supportedTool } from '../src/coach/next/registry.ts'
import { defaultTools, discover, suggestPhrase, taskFor } from '../src/coach/next/finder.ts'
import { paths, compact } from '../src/coach/next/searchPaths.ts'
import { originals } from '../src/coach/next/originals.ts'
import { examples } from '../src/coach/next/stpr.ts'

test('N123 preserves tool names and orders every query for a task by the first usable step', () => {
  const seen = new Set<string>()
  for (const path of paths)
    for (const q of path.queries) {
      const key = compact(q)
      assert.ok(key && !seen.has(key), q)
      seen.add(key)
      assert.equal(taskFor(q), path, q)
      const results = discover(q).map((x) => x.id)
      assert.deepEqual(results.slice(0, path.tools.length), path.tools, q)
      const resolved = results.map((x) => revised[x] ?? x)
      assert.equal(new Set(resolved).size, resolved.length, q)
    }
  for (const row of [...catalog, ...activities])
    for (const name of row.text.split('|').slice(0, 3)) assert.equal(taskFor(name), undefined, name)
  for (const q of [
    '내 목소리를 분석하고 싶어요',
    '보컬 분석해 줘',
    '노래를 분석해주세요',
    'I want to analyze my voice',
  ])
    assert.deepEqual(taskFor(q)?.tools, ['N131', 'N077', 'N069'], q)
  assert.equal(taskFor('내 녹음')?.shortcut, 'records')
  assert.equal(taskFor('녹음')?.shortcut, 'record')
})

test('N123 offers all matching excerpts in the JP picker without changing a song on a guess', () => {
  for (const q of ['もっ', 'モッ', 'motto', '못토']) {
    assert.equal(suggestPhrase(q).index, 0, q)
    assert.equal(discover(q)[0]?.id, 'JP', q)
  }
  assert.deepEqual(suggestPhrase('たい'), { index: -1, choices: [0, 10] })
  assert.equal(suggestPhrase('mo').index, -1)
  assert.equal(suggestPhrase('も').index, -1)
})

const ids = Array.from({ length: 144 }, (_, i) => 'N' + String(i + 1).padStart(3, '0'))
const docs = readFileSync('docs/next-tools.ko.md', 'utf8')
const Korean = (id: string) => activityById.get(id)?.text.split('|')[0]

test('Every route can be found directly, including previous tools and aliases, by its name or code', () => {
  assert.deepEqual(
    activities.map((x) => x.id),
    ['JP', 'CV', ...ids],
  )
  assert.equal(catalog.length, 96)
  assert.equal(new Set(defaultTools.map((x) => x.id)).size, 96 + 132 + 2)
  assert.equal(Object.keys(revised).length, 12)
  const ambiguous: string[] = []
  for (const row of [...catalog, ...activities]) {
    assert.ok(row.group >= 0 && row.group < groups.length)
    assert.deepEqual(
      discover(row.id.toLowerCase()).map((x) => x.id),
      [row.id],
    )
    assert.ok(supportedTool(row.id))
    const names = row.text.split('|').slice(0, 3)
    assert.equal(names.length, 3)
    for (const name of names) {
      assert.ok(name.trim().length >= 1)
      const answer = discover(name)
      const alias = (key: string) => revised[key] ?? key
      if (alias(answer[0]?.id) !== alias(row.id)) ambiguous.push(row.id + ' ' + name + ' -> ' + answer[0]?.id)
    }
  }
  for (const x of activities) for (const ref of x.related) assert.ok(supportedTool(ref), x.id + ' / ' + ref)
  assert.deepEqual(ambiguous, [])
})

test('CV and N001–N144 guide rows have the displayed title, a procedure, an observable result and a linked browser check', () => {
  const seen: string[] = []
  for (const chapter of docs.split(/^## /m)) {
    const entries = [...chapter.matchAll(/^\| (CV|N\d{3}) \| ([^|\n]+) \| ([^|\n]+) \| ([^|\n]+) \|$/gm)]
    if (!entries.length) continue
    const files = Array.from(chapter.matchAll(/\]\(\.\.\/tests\/([\w.-]+\.(?:py|test\.ts))\)/g), (m) => m[1])
    const scripts = files.map((f) => [f, readFileSync('tests/' + f, 'utf8')])
    for (const [, id, name, action, result] of entries) {
      assert.equal(name, Korean(id), id)
      assert.ok(action.length >= 12 && result.length >= 12, id)
      assert.ok(
        scripts.some(([file, s]) => file.endsWith('.py') && s.includes(id)),
        id + ' browser',
      )
      assert.ok(
        scripts.some(([file, s]) => file.endsWith('.test.ts') && s.includes(id)),
        id + ' unit',
      )
      seen.push(id)
    }
  }
  assert.deepEqual(seen, ['CV', ...ids])
})

test('Only 12 distinct group works in the built-in Japanese set, each with a citation and an exact title search', () => {
  assert.equal(new Set(originals.map((row) => row[2])).size, 12)
  assert.equal(examples.length, 12)
  const normalize = (value: string) =>
    value
      .normalize('NFKC')
      .replace(/[^\p{L}\p{N}]/gu, '')
      .toLowerCase()
  assert.equal(new Set(examples.map((x) => normalize(x.name))).size, 12)
  for (const column of [0, 1] as const) {
    const phrases = examples.map(({ words }) => normalize(words.map((row) => row[column]).join('')))
    assert.equal(new Set(phrases).size, 12)
    assert.ok(phrases.every((line) => line.length > 0 && !/\p{Script=Hangul}/u.test(line)))
  }
  originals.forEach(([title, ko, id], i) => {
    const x = examples[i]
    assert.equal(x.name, title)
    const row = docs.split('\n').find((s) => s.startsWith('| [' + title + ']('))
    assert.ok(row?.includes(' | ' + x.writer + ' | '), title)
    assert.ok(docs.includes('[' + title + '](' + x.citation + ')'), title)
    assert.ok(readFileSync('public/THIRD-PARTY.txt', 'utf8').includes(x.citation), title)
    assert.equal(x.citation, 'https://www.uta-net.com/song/' + id + '/')
    assert.ok(
      x.writer && x.words.length && x.words.every(([original, kana, meaning]) => original && kana && meaning),
    )
    assert.equal(discover(title)[0]?.id, 'JP', title)
    for (const phrase of ko.split(' ')) assert.equal(discover(phrase)[0]?.id, 'JP', phrase)
  })
})

import { makePhrase, phraseSlots } from '../src/coach/next/mora.ts'
test('N123 N033 a Japanese sound query suggests an original with a matching unit; a song name wins', () => {
  for (const [kind, names] of Object.entries({
    stop: ['촉음 연습', 'っ', 'ッ', '促音', '일본어 っ', 'small tsu', 'sokuon'],
    nasal: ['ん', 'ン', '撥音', 'ん 연습', '비음 ん', '코소리', '일본어 발음 ん', 'moraic n'],
    long: ['장음', '長音', '장모음', 'ー', 'long vowel', '일본어 장음 연습'],
    glide: ['요음', '拗音', 'きゃ', 'ゅ', 'small kana', '일본어 요음'],
  })) {
    for (const q of names) {
      const suggested = suggestPhrase(q)
      assert.equal(suggested.kind, kind, q)
      assert.equal(discover(q)[0]?.id, 'JP', q)
      const g = makePhrase(examples[suggested.index], 60, 440)
      assert.ok(
        phraseSlots(g, [0, g.duration]).some((x) => x.m.kind === kind),
        q,
      )
      if (q.length === 1) assert.ok(discover(q).length <= 6, q)
    }
  }
  assert.equal(suggestPhrase('청춘초콜릿 장음').index, 7)
  assert.equal(suggestPhrase('스토푸리').index, -1)
  assert.equal(suggestPhrase('가이드 없는 연습').index, -1)
  assert.equal(discover('N033')[0].id, 'N033')
  assert.deepEqual(discover('促音', 0), [])
})

import { instructions, koreanInstructions, usageKeys } from '../src/coach/next/usage.ts'

test('Every tool and revision has on-device instructions in all three UI languages, in reading order', () => {
  const expected = [...catalog, ...activities].map((x) => x.id).sort()
  const korean = koreanInstructions(readFileSync('docs/practice-tools.ko.md', 'utf8') + '\n' + docs)
  assert.deepEqual(Object.keys(korean).sort(), expected)
  assert.deepEqual(Object.keys(instructions).sort(), expected)
  for (const id of expected) {
    const [en, ja] = instructions[id]
    assert.ok(en.length > 20 && /[a-z]/.test(en) && !/[가-힣]/.test(en), id + ' en')
    assert.ok(ja.length > 10 && /[ぁ-ん]/.test(ja) && !/[가-힣]/.test(ja), id + ' ja')
    assert.ok(korean[id].length > 10 && /[가-힣]/.test(korean[id]) && !/[\x60*]/.test(korean[id]), id + ' ko')
    const key = (s: string) => revised[s] ?? s
    const links = usageKeys(id)
    assert.equal(links[0], id)
    assert.deepEqual(
      links.sort(),
      expected.filter((test) => key(test) === key(id)),
      id,
    )
  }
})

test('Guide links accept the 242 known tool IDs or 12 original numbers, not arbitrary input', () => {
  for (const { id } of [...activities, ...catalog]) assert.equal(guideSearch('#find=' + id), id)
  for (const [name, , number] of originals) assert.equal(guideSearch('#find=JP-' + number), name)
  for (const id of [
    '',
    'N000',
    'N145',
    'N009&next',
    'JP-123456',
    'JP-287983/',
    'A09',
    'JP%0a',
    '私の練習',
    '../',
    '<a>',
  ]) {
    assert.equal(guideSearch('#find=' + id), undefined)
  }
  assert.equal(guideSearch('#play=JP'), undefined)
})

test('The help panel only bundles actions from each handout row', () => {
  const row = '| N023 | Name | **곡을 찾아보세요.** | Outcome |'
  const data = koreanInstructions(['Context', row, 'Notes', '[link](other.md)'].join('\n'))
  assert.deepEqual(Object.keys(data), ['JP', 'N023'])
  assert.equal(data.N023, '곡을 찾아보세요.')
  assert.throws(() => koreanInstructions(row + '\n' + row), /N023/)
  const korean = koreanInstructions(readFileSync('docs/practice-tools.ko.md', 'utf8') + '\n' + docs)
  for (const s of Object.values(korean)) assert.doesNotMatch(s, /(?:https?:\/\/|\.py\b|\.md\b)/)
})
