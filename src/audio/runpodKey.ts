// Deliberately separate from preferences, library data and portable backups.
// Keep the wrapping key non-exportable and never populate a form with the secret.
type WrappedKey = { key: CryptoKey; iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer }

function access<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open('stvorhy-credentials', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('keys')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('keys', mode)
        const req = operation(tx.objectStore('keys'))
        tx.oncomplete = () => resolve(req.result)
        tx.onabort = () => reject(tx.error)
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

export async function hasRunpodKey() {
  return (await access('readonly', (store) => store.count('runpod'))) > 0
}

export async function saveRunpodKey(value: string) {
  const apiKey = value.trim()
  if (!apiKey) {
    await access('readwrite', (store) => store.delete('runpod'))
    return
  }
  if (!/^[!-~]+$/.test(apiKey)) throw Error('Runpod API key')
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(apiKey),
  )
  await access('readwrite', (store) => store.put({ key, iv, ciphertext }, 'runpod'))
}

export async function readRunpodKey() {
  const record: WrappedKey | undefined = await access('readonly', (store) => store.get('runpod'))
  if (!record) throw Error('Runpod API key')
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv }, record.key, record.ciphertext)
  return new TextDecoder().decode(bytes)
}
