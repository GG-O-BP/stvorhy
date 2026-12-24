// STV1 fixes KDF parameters. Authenticate the complete header as well as the payload.
const magic = new TextEncoder().encode('STV1')
const saltEnd = 20,
  headerEnd = 32
async function key(pass: string, salt: Uint8Array<ArrayBuffer>) {
  const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, hash: 'SHA-256', iterations: 600000 },
    secret,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
export async function protect(data: Uint8Array<ArrayBuffer>, pass: string) {
  const header = crypto.getRandomValues(new Uint8Array(headerEnd))
  header.set(magic)
  const aes = await key(pass, header.slice(4, saltEnd))
  const payload = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: header.slice(saltEnd), additionalData: header },
    aes,
    data,
  )
  const out = new Uint8Array(headerEnd + payload.byteLength)
  out.set(header)
  out.set(new Uint8Array(payload), headerEnd)
  return out
}
export const protectedFile = (data: Uint8Array) => magic.every((v, i) => data[i] === v)
export async function unprotect(data: Uint8Array<ArrayBuffer>, pass: string) {
  if (!protectedFile(data) || data.length < headerEnd + 16) throw Error('STV1')
  const header = data.slice(0, headerEnd)
  const aes = await key(pass, header.slice(4, saltEnd))
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: header.slice(saltEnd), additionalData: header },
      aes,
      data.subarray(headerEnd),
    ),
  )
}
const lockId = 'stvorhy-screen-lock'
export function locked() {
  try {
    return !!localStorage.getItem(lockId)
  } catch {
    return false
  }
}
export async function lockScreen(pass: string) {
  const data = await protect(crypto.getRandomValues(new Uint8Array(32)), pass)
  localStorage.setItem(lockId, JSON.stringify([...data]))
}
export async function unlockScreen(pass: string) {
  const token = localStorage.getItem(lockId)
  if (!token) return
  await unprotect(new Uint8Array(JSON.parse(token)), pass)
  if (token === localStorage.getItem(lockId)) localStorage.removeItem(lockId)
}
