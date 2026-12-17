// Static only. Parse the app's local TypeScript import graph. Do not import
// the app, load a song, request devices or open a network connection.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve, relative, sep } from 'node:path'
import { parseSync, Visitor } from 'rolldown/utils'

const root = resolve(import.meta.dirname, '../src')
const sources = new Map()
function name(n) {
  if (!n) return ''
  if (n.type === 'ThisExpression') return 'this'
  if (n.type === 'MemberExpression' && !n.computed) return name(n.object) + '.' + n.property.name
  if (n.type === 'ChainExpression') return name(n.expression)
  return n.name ?? ''
}
function scan(path) {
  const file = relative(root, path).split(sep).join('/')
  if (sources.has(file)) return
  const { program, errors } = parseSync(file, readFileSync(path, 'utf8'))
  assert.equal(errors.length, 0, file + ' ' + errors[0]?.message)
  const used = new Set()
  const imports = new Set()
  sources.set(file, used)
  new Visitor({
    ImportExpression(n) {
      if (n.source.type === 'Literal' && n.source.value.startsWith('.')) imports.add(n.source.value)
    },
    CallExpression(n) {
      used.add(name(n.callee) + '()')
    },
    NewExpression(n) {
      used.add('new ' + name(n.callee))
    },
    JSXOpeningElement(n) {
      used.add('<' + name(n.name) + '>')
    },
    MemberExpression(n) {
      used.add(name(n))
    },
    AssignmentExpression(n) {
      used.add(name(n.left) + '=')
    },
    UnaryExpression(n) {
      if (n.operator === '!') used.add('!' + name(n.argument))
    },
  }).visit(program)
  for (const node of program.body) {
    if (node.type !== 'ImportDeclaration' || node.importKind === 'type' || !node.source.value.startsWith('.'))
      continue
    if (node.specifiers.length && node.specifiers.every((s) => s.importKind === 'type')) continue
    imports.add(node.source.value)
  }
  for (const source of imports) {
    const base = resolve(dirname(path), source)
    const dep = [base, base + '.ts', base + '.tsx'].find(
      (p) => p.startsWith(root + sep) && /\.tsx?$/.test(p) && existsSync(p),
    )
    if (dep) scan(dep)
  }
}
scan(resolve(root, 'main.tsx'))

// Only structural checkpoints. A call site does not prove its runtime outcome.
const checks = {
  R017: {
    'coach/Training.tsx': ['<Keyboard>'],
    'coach/Keyboard.tsx': ['new KeyLink', 'link.current.share()', 'receivePhrase()', '<PhrasePreview>'],
    'coach/keys.ts': [
      'connect()',
      'encodePhrase()',
      'this.peer.send()',
      'decodePhrase()',
      'this.hooks.phrase()',
    ],
    'coach/direct.ts': ['pc.createDataChannel()', 'invoke()'],
    'coach/keyProtocol.ts': ['parseBeat()', 'validHeader()', 'sequence()'],
    'coach/PhrasePreview.tsx': ['apply()', 'c.update()', 'c.book.patterns'],
  },
  R076: {
    'coach/Training.tsx': ['<Keyboard>'],
    'coach/Keyboard.tsx': [
      'keys.map()',
      'strike()',
      'new MidiKeys',
      'attachMidi()',
      'midiKeys.current.filter()',
    ],
    'coach/midi.ts': [
      'navigator.requestMIDIAccess()',
      'invoke()',
      'keys.input()',
      'this.matches()',
      'this.route.reverse',
      'keys.remove()',
    ],
    'studio.ts': ['this.prefs.metronome', 'ctx.createOscillator()'],
    'expert.tsx': ['<Spectrum>'],
    'graphs.tsx': ['<Monitor>', 'pitchReading()'],
  },
  R088: {
    'coach/Training.tsx': ['c.measure()', '<DelayTrace>'],
    'coach/session.ts': ['probe()', 'measureDelay()', 'this.calibration='],
    'coach/calibration.ts': ['new Correlation', 'arrival()', 'percentile()'],
    'coach/DelayTrace.tsx': ['s.set()', 's.prefs.checked'],
    'studio.ts': [
      'watchAudioPorts()',
      'watchNativeAudio()',
      'this.routeChanged()',
      'this.captured.checked=',
      'this.coach.measured()',
    ],
    'coach/Review.tsx': ['conditions.checked'],
  },
  R096: {
    'coach/Training.tsx': ['<Duo>'],
    'coach/Duo.tsx': [
      'new PairCheck',
      'new RelativeTiming',
      'frame()',
      'check.inspect()',
      'hold()',
      '!held',
      'timing.current.add()',
      '<Timing>',
      '<Separation>',
    ],
    'coach/inputPair.ts': ['c.compute()', 'c.fit()', 'this.held=', 'report.unstable=', 'report.change='],
  },
  R098: {
    'coach/SongPractice.tsx': ['<FollowSetup>'],
    'coach/FollowPanel.tsx': ['entryPoints()', 'c.follow()', 'positionAt()', 's.playFiltered()'],
    'coach/session.ts': ['new Accompanist', 'this.start()'],
    'coach/follow.ts': [
      'new Follower',
      'this.follower.listen()',
      'this.follower.rate',
      'new EntryGate',
      'this.gate.accept()',
      'bestStart()',
      'song.follow=',
    ],
    'studio.ts': ['stream.render()', 'follow.seal()', 'this.coach.run.follow'],
    'coach/Review.tsx': ['!conditions.freeTime', '<FollowReview>'],
  },
}
assert.deepEqual(Object.keys(checks).sort(), ['R017', 'R076', 'R088', 'R096', 'R098'])
for (const [id, files] of Object.entries(checks)) {
  assert.ok(Object.keys(files).length, id + ' · 정적 검증 목록 누락')
  let count = 0
  for (const [file, sites] of Object.entries(files)) {
    assert.ok(sites.length, id + ' · ' + file + ' · 정적 확인 지점 누락')
    const used = sources.get(file)
    assert.ok(used, id + ' · ' + file + ' · main.tsx에서 연결되지 않은 파일')
    for (const site of sites) {
      assert.ok(used.has(site), id + ' · ' + file + ' · 정적 확인 지점 누락 ' + site)
      count++
    }
  }
  console.log(id + ' · 정적 검증 통과 · ' + Object.keys(files).length + '개 파일, ' + count + '개 지점')
}
