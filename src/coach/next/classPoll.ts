export const pollId = () => crypto.getRandomValues(new Uint32Array(1))[0] || 1
const storage = 'stvorhy-poll:'
const clearStale = () => {
  const previous = Object.keys(localStorage).filter((k) => k.startsWith(storage))
  for (const key of previous) {
    const raw = localStorage.getItem(key)?.split('/')
    if (!raw || !(+raw[0] > Date.now() - 3600000)) localStorage.removeItem(key)
  }
}
// Scoped to a single random host question and browser profile. No answer or
// student identity in storage. Only called on the student's opt-in click.
export function voter(id: number) {
  const key = storage + id
  try {
    clearStale()
    const previous = Number(localStorage.getItem(key)?.split('/')[1])
    if (Number.isInteger(previous) && previous > 0 && previous <= 4294967295) return previous
    const n = pollId()
    localStorage.setItem(key, Date.now() + '/' + n)
    return n
  } catch {
    return undefined
  }
}
export function forgetPoll(id: number) {
  try {
    localStorage.removeItem(storage + id)
  } catch {
    /* storage disabled */
  }
}
export type Poll = { id: number; question: number; selected?: number; result?: number[] }
export const validPollID = (n: number) => Number.isSafeInteger(n) && n >= 1 && n <= 4294967295

// No per-seat responses are exposed. A second tab may share the ballot ID,
// but not provide a second vote. Round-trip time is never read here.
export class AnonymousTally {
  private waiting: Set<number>
  private devices = new Set<number>()
  private cells = [0, 0, 0, 0]
  private repeated = 0
  private closed = false
  readonly id: number
  constructor(id: number, seats: number[]) {
    this.id = id
    this.waiting = new Set(seats)
  }
  respond(id: number, seat: number, token: number, option: number) {
    if (
      this.closed ||
      id !== this.id ||
      !this.waiting.has(seat) ||
      !validPollID(token) ||
      !Number.isInteger(option) ||
      option < 0 ||
      option > 3
    )
      return false
    this.waiting.delete(seat)
    if (this.devices.has(token)) {
      this.repeated++
      return false
    }
    this.devices.add(token)
    this.cells[option]++
    return true
  }
  summary() {
    return { responded: this.devices.size, pending: this.waiting.size, duplicates: this.repeated }
  }
  finish() {
    this.closed = true
    const counts = this.cells.slice()
    const hidden = counts.filter((v) => v > 0 && v < 3)
    // Complementary suppression keeps a single small category from being
    // inferred from the total and the other published counts.
    const suppress = this.devices.size < 5 || hidden.length === 1
    const result = counts.map((n) => (!suppress && n >= 3 ? n : 0))
    this.waiting.clear()
    this.devices.clear()
    this.cells.fill(0)
    return result
  }
}
