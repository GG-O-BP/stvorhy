import { hiragana } from './kana.ts'
export type Lexeme = { word: string; kana: string; sound: string; alternatives: string[]; unknown: boolean }
type Arc = { left: number; right: number; cost: number; word: string; kana: string; sound: string }
type State = { arc: Arc; sum: number; prev?: State }
const empty: Arc = { left: 0, right: 0, cost: 0, word: '', kana: '', sound: '' }
export function lexicon(data: string, costs: Int16Array) {
  const offsets: number[] = [0]
  for (let i = 0; i < data.length; i++) if (data.charCodeAt(i) === 10) offsets.push(i + 1)
  offsets.push(data.length + 1)
  const width = costs[0]
  if (!width || width * costs[1] + 2 !== costs.length || offsets.length < 2) throw Error('IPADIC')
  const cost = (a: number, b: number) => costs[2 + a + width * b]
  // Narrow to a prefix of the sorted text. Avoid building a graph of
  // hundreds of thousands of JS dictionary objects on mobile.
  function lowerBound(prefix: string, lo = 0, hi = offsets.length - 1) {
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (data.slice(offsets[mid], offsets[mid] + prefix.length) < prefix) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  function arcs(text: string, start: number) {
    const out: Arc[] = []
    let lo = 0
    for (let end = start + 1; end <= Math.min(start + 64, text.length); end++) {
      const word = text.slice(start, end)
      lo = lowerBound(word, lo)
      if (!data.startsWith(word, offsets[lo])) break
      for (let j = lo; data.startsWith(word + '\t', offsets[j]); j++) {
        const [, l, r, c, k, s] = data.slice(offsets[j], offsets[j + 1] - 1).split('\t')
        out.push({ left: +l, right: +r, cost: +c, word, kana: hiragana(k), sound: hiragana(s || k) })
      }
    }
    return out
  }
  return function tokenize(raw: string) {
    const text = raw.normalize('NFKC')
    if (text.length > 8000) throw RangeError('8000')
    const options: Map<number, State>[] = Array.from({ length: text.length + 1 }, () => new Map())
    options[0].set(0, { sum: 0, arc: empty })
    for (let i = 0; i < text.length; i++) {
      const prev = options[i]
      if (!prev.size) continue
      const word = String.fromCodePoint(text.codePointAt(i)!)
      const choices = /[\p{P}\s]/u.test(word) ? [] : arcs(text, i)
      if (!choices.some((x) => x.word.length === word.length))
        choices.push({ ...empty, word, cost: /[\p{P}\s]/u.test(word) ? 0 : 13000 })
      for (const arc of choices) {
        let sum = Infinity,
          prior: State | undefined
        for (const s of prev.values()) {
          const total = s.sum + cost(s.arc.right, arc.left) + arc.cost
          if (total < sum) {
            sum = total
            prior = s
          }
        }
        const next = options[i + arc.word.length]
        if (!next.has(arc.right) || next.get(arc.right)!.sum > sum)
          next.set(arc.right, { arc, sum, prev: prior })
      }
      prev.clear()
    }
    const last = [...options.at(-1)!.values()].sort(
      (a, b) => a.sum + cost(a.arc.right, 0) - b.sum - cost(b.arc.right, 0),
    )
    const result: Lexeme[] = []
    for (let node: State | undefined = last[0]; node?.prev; node = node.prev) {
      const { word, kana, sound } = node.arc
      const unknown = !kana && /[\p{Script=Han}a-zA-Z0-9]/u.test(word)
      const alternatives = [
        ...new Set(
          arcs(word, 0)
            .filter((x) => x.word === word && x.kana !== kana)
            .sort((a, b) => a.cost - b.cost)
            .map((v) => v.kana),
        ),
      ].slice(0, 15)
      result.push({
        word,
        kana: kana || hiragana(word),
        sound: sound || hiragana(word),
        unknown,
        alternatives,
      })
    }
    return result.reverse()
  }
}
