// Node 24. Run data is read locally only. The index contains no
// practice recordings, user database or references to local file paths.
// Screenshots include short, credited group excerpts and a synthetic input.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { parseKana } from '../src/audio/kana.ts'
import { originals } from '../src/coach/next/originals.ts'
import { examples } from '../src/coach/next/stpr.ts'
import { catalog, groups, words } from '../src/coach/tools/catalog.ts'
import { activities, revised } from '../src/coach/next/registry.ts'
import { koreanInstructions, usageKeys } from '../src/coach/next/usage.ts'
import { companions, excerptTerms, symptoms } from '../src/coach/next/finder.ts'
import { compact, paths } from '../src/coach/next/searchPaths.ts'

const [dest, run] = process.argv.slice(2)
assert.ok(
  dest?.endsWith('.html'),
  'node --experimental-strip-types tools/training-guide.ts OUTPUT.html [results.json]',
)
const read = (name: string) => readFileSync(name, 'utf8').replaceAll('\r', '')
const newest = read('docs/next-tools.ko.md')
const legacy = read('docs/practice-tools.ko.md')
const guidance = legacy + '\n' + newest
const verification = read('docs/next-verification.ko.md')
const action = koreanInstructions(guidance)
const unique = <T>(a: T[]) => [...new Set(a)]
const codes = (s: string) => unique(s.match(/\b(?:N\d{3}|[A-L]0[1-8]|JP|CV)\b/g) ?? [])
const clean = (s: string) =>
  s
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*\x60]/g, '')
    .trim()
function external(s: string) {
  const url = new URL(s)
  assert.ok(['https:', 'http:'].includes(url.protocol) && !url.username && !url.password, s)
  return url.href
}
type Link = { name: string; url: string }
function links(line: string) {
  return Array.from(line.matchAll(/\[([^\]]+)\]\((https?:\/\/\S+?)\)(?=\s|　|$|[.,가-힣])/gu), (m) => ({
    name: m[1],
    url: external(m[2]),
  }))
}
const topics = [
  ['stop', '촉음 っ'],
  ['nasal', '비음 ん'],
  ['long', '장음 ー'],
  ['glide', '요음 ゃゅょ'],
]
const songs = examples.map((e, i) => {
  const kinds = new Set<string>(
    e.words.flatMap(([, kana, , sung]) => parseKana(sung || kana).map((u) => u.kind)),
  )
  return {
    title: e.name,
    target: 'JP-' + originals[i][2],
    phrases: unique(excerptTerms[i]),
    ko: originals[i][1],
    credit: e.writer,
    url: external(e.citation),
    bpm: e.bpm,
    topic: e.focus.split('|')[0],
    tags: topics.filter(([k]) => kinds.has(k)).map(([, v]) => v),
  }
})
assert.equal(songs.length, 12)
const scenarios = newest
  .split('## 지금 어려운 부분으로 찾기')[1]
  .split('## 한 소절의 판정과 복습')[0]
  .split('\n')
  .filter((line) => line.startsWith('| '))
  .slice(2)
  .map((line) => {
    const [name, how, see] = line.slice(2, -2).split(' | ').map(clean)
    return { name, how, see, ids: codes(how + ' ' + see) }
  })
assert.equal(scenarios.length, 8)
const rows = new Map(
  Array.from(
    guidance.matchAll(/^\| (CV|[A-L]\d{2}|N\d{3}) \| ([^|\n]+) \| ([^|\n]+) \| ([^|\n]+) \|$/gm),
    (m) => [m[1], clean(m[4])],
  ),
)
const index = new Map<string, string[]>()
for (const section of newest.split(/^## /m)) {
  const files = unique(
    Array.from(section.matchAll(/\]\(\.\.\/tests\/([\w.-]+\.(?:py|test\.ts))\)/g), (m) => m[1]),
  )
  const src = files.map((file) => read('tests/' + file))
  for (const [, id] of section.matchAll(/^\| (CV|N\d{3}) \|/gm)) {
    const evidence = files.filter((_, i) => src[i].includes(id))
    assert.ok(evidence.some((x) => x.endsWith('.py')) && evidence.some((x) => x.endsWith('.test.ts')), id)
    index.set(id, evidence)
  }
}
assert.equal(index.size, 145)
const report = run ? JSON.parse(read(run)) : undefined
const checks: { name: string; exit: number }[] = report?.results ?? []
const passing = new Set(checks.filter((v) => v.exit === 0).map((v) => v.name + '.py'))
if (run) {
  assert.equal(report.cases, '1-144', 'Run the full N001–N144 range.')
  assert.deepEqual(
    checks.map((v) => v.name),
    report.scripts,
    'Wait until every selected test finishes.',
  )
  assert.ok(
    checks.length && checks.length === passing.size,
    'The browser run includes duplicates or failures.',
  )
  // Only a full run can carry the check marks. Keep the first exercises
  // in sync with the end-to-end list in tests/verify-next.py.
  for (const name of [
    'japanese',
    'practice_tools',
    'tool_flows',
    'exchange',
    'follow_wait',
    'input_timing',
    'note_review',
  ]) {
    assert.ok(passing.has(name + '.py'), 'Missing browser check ' + name)
  }
  assert.ok(Number.isInteger(report.backupMB) && report.backupMB > 0 && report.backupMB <= 1000)
  assert.equal(typeof report.ffmpeg, 'boolean')
  assert.equal(typeof report.demucs, 'boolean')
  for (const script of readdirSync('tests').filter(
    (f) => /^next_.*\.py$/.test(f) && f !== 'next_driver.py',
  )) {
    assert.ok(passing.has(script), 'Missing browser check ' + script)
  }
}
const shortcuts = [
  '가사 까먹음',
  '삑사리',
  '박자 밀림',
  '음이 낮아져요',
  '가이드 없이',
  '숨 부족',
  '내 키',
  '일본어',
  '고음 부담',
  '녹음 복구',
  '목소리 흔들림',
  '목이 아파',
  '톤이 달라요',
  '오프라인',
  '잘 안 들려요',
  '자꾸 늦어요',
  '박자가 밀려요',
]
const tools = [...activities, ...catalog].map((row) => {
  const { id, group, text } = row
  const [name, en, ja, ...keywords] = text.split('|')
  const synonyms = shortcuts.filter((q) => symptoms(q).some((x) => x.id === id))
  const check =
    id === 'JP'
      ? '내 녹음을 가이드와 번갈아 듣고 같은 모라를 다시 부를 수 있습니다. 질문에 선택한 시각이 남습니다.'
      : rows.get(id)
  const related = unique([...usageKeys(id), ...companions(id), ...codes(action[id] + ' ' + check)]).filter(
    (x) => x !== id,
  )
  const proof =
    id === 'JP'
      ? [
          'japanese.py',
          'next_originals.py',
          'next_phrase.py',
          'next_trainer.py',
          'next_permission.py',
          'next_meter.py',
          'next_links.py',
          'next_result.py',
        ]
      : (index.get(id) ?? ['practice_tools.py'])
  const browser = proof.filter((v) => v.endsWith('.py'))
  const tested = !!run && browser.every((x) => passing.has(x))
  assert.ok(check && action[id] && (!run || tested), id + ' ' + browser)
  return {
    id,
    group: groups[group].split('|')[0],
    name,
    en,
    ja,
    keywords: [...keywords, ...synonyms, words[id] ?? ''].join(' '),
    matches: Object.fromEntries(
      paths.flatMap((path) => {
        const order = path.tools.indexOf(id)
        return order < 0 ? [] : path.queries.map((q) => [compact(q), 95 - order])
      }),
    ),
    action: clean(action[id]),
    check,
    related,
    category:
      id === 'JP' || id === 'CV'
        ? '일본어 트레이너'
        : revised[id]
          ? '기존 도구 개선'
          : id.startsWith('N')
            ? '추가 기능'
            : '기존 도구',
    proof,
    tested,
  }
})
assert.equal(tools.length, 242)
for (const row of [...tools, ...scenarios]) {
  for (const id of 'related' in row ? row.related : row.ids)
    assert.ok(
      tools.some((t) => t.id === id),
      id,
    )
}
const start = Array.from(newest.split('## 스토푸리')[0].matchAll(/^\d\. (.*)$/gm), (m) => clean(m[1]))
const verify = verification
  .split(/^## /m)
  .slice(1)
  .map((section) => {
    const [name, ...content] = section.split('\n')
    const parts = content
      .join('\n')
      .trim()
      .split(/\n{2,}/)
      .map((part) => {
        if (part.startsWith('| '))
          return {
            table: part
              .split('\n')
              .filter((s) => !s.startsWith('| ---'))
              .map((s) => s.slice(2, -2).split(' | ').map(clean)),
          }
        if (part.startsWith('### ')) return { heading: clean(part.slice(4)) }
        return { body: clean(part) }
      })
    return { name, parts, links: links(section) }
  })
const footage = report?.ffmpeg ? '추가 영상 파일 포함' : '추가 영상 파일 제외'
const tracks = report?.demucs ? '기본 분리와 6트랙 분리' : '기본 분리만'
verify[0].parts.unshift({
  body: report
    ? '이번 확인표는 브라우저 검사 ' +
      checks.length +
      '개의 결과를 담았습니다. ' +
      'N130 백업 ' +
      report.backupMB +
      ' MB · N094 ' +
      tracks +
      ' · N104·N143 ' +
      footage +
      '. 통과한 항목도 실제 기기의 입력 지연과 소리 크기를 먼저 확인하세요.'
    : '이 파일에는 새로 실행한 브라우저 검사 결과가 없습니다. 확인표는 각 기능의 사용 순서와 확인 기준만 담고, 아래 기록은 문서를 작성할 때 측정한 결과입니다.',
})
// These seven fixtures come only from tests/guide_steps.py in a clean profile.
// Keep an explicit list. Do not scan a screenshots directory for other files.
const walkthrough = [
  [
    'start',
    '시작하기',
    '트레이닝에서 일본어 가창 트레이너를 여세요. 피치-볼륨 보기에서는 빈 그래프 가운데의 바로가기를 눌러도 됩니다.',
    '일본어 가창 트레이너 시작 버튼',
  ],
  [
    'sound',
    '소리 고르기',
    '소리로 찾기에서 촉음 っ을 고르세요. 첫 곡 スキスキ星人을 그대로 두면 연습할 っ이 선택됩니다.',
    '스토푸리 오리지널의 소리 필터와 곡 선택',
  ],
  [
    'piano',
    '건반 듣기',
    '건반 듣기로 っ에서 한 모라 쉬는 자리를 찾아보세요. 이 소절로 시작을 누르면 선택한 っ이 유지됩니다. 원곡과 다른 연습용 음형입니다. 키보드로는 검색 직후 Tab → Enter로 건반 버튼에 갈 수 있어요. 모라 줄에서 ← →로 옮기고 Enter로 고르세요.',
    '건반 듣기와 이 소절로 시작 버튼',
  ],
  [
    'record',
    '소절 녹음',
    '소절 녹음을 누르고 마이크를 허용한 뒤 따라 부르세요. 모라 줄에서 지금 부를 소리를 볼 수 있습니다. 마이크를 허용하지 않아도 소절 듣기는 됩니다.',
    '소절 듣기와 소절 녹음 버튼',
  ],
  [
    'listen',
    '비교 듣기',
    '‘가이드 → 내 녹음’으로 이어 들으세요. 9/10은 높이를 확인한 음이 열 개 중 아홉 개라는 뜻입니다. ‘미확인 1 · み’로 이유를 확인하고 ‘し · 여기부터 확인’으로 높게 낸 음을 찾으세요.',
    '합성음에서 확인한 9개 중 높게 낸 し 한 음, 미확인 み 한 음, 리듬 보류 표시와 비교 듣기 버튼',
  ],
  [
    'again',
    '부분 재시도',
    '모라 줄에서 っ을 고르고 ‘내 소리 · 앞뒤 포함’을 누르세요. 앞 모음이 닫히고 다음 소리가 시작되는 때를 들은 뒤 ‘앞뒤 모라와 녹음’으로 다시 불러 보세요. 같은 높이의 두 음이 붙어 들릴 때도 써 보세요.',
    '촉음 한 모라와 내 소리 · 앞뒤 포함, 표시, 질문, 앞뒤 모라와 녹음',
  ],
  [
    'ask',
    '질문 남기기',
    '부분 녹음에서 이 모라에 질문을 누르세요. 질문 구간을 듣고 글을 남기면 이 기기에만 저장됩니다. 일본어 소절로 돌아가기를 누르면 같은 っ에서 계속할 수 있습니다.',
    '질문 구간 듣기, 질문 입력과 기기 안에 저장하는 버튼',
  ],
].map(([file, name, body, alt]) => {
  const png = readFileSync('docs/practice/jp-steps/' + file + '.png')
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  const width = png.readUInt32BE(16) / 2
  const height = png.readUInt32BE(20) / 2
  assert.ok(width <= 390 && height <= 310 && width > 0 && height > 0)
  return { name, body, alt, width, height, image: 'data:image/png;base64,' + png.toString('base64') }
})
const payload = {
  walkthrough,
  topics: topics.map(([, v]) => v),
  songs,
  scenarios,
  tools,
  start,
  verify,
  tests: checks.length,
}
const html = read('tools/training-guide.html')
assert.ok(html.includes('"__GUIDE_JSON__"'))
writeFileSync(
  dest,
  html.replace('"__GUIDE_JSON__"', () =>
    JSON.stringify(payload).replaceAll('<', '\\u003c').replaceAll('&', '\\u0026'),
  ),
  { flag: 'wx' },
)
console.log('Training guide', songs.length, tools.length, scenarios.length, checks.length)
