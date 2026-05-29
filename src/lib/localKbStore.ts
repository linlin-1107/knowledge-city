import type { KbDocMeta, KbDocRecord } from './types'

const DB_NAME = 'kc-personal-kb'
const DB_VER = 1
const STORE = 'documents'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER)
    req.onerror = () => reject(req.error ?? new Error('indexedDB open failed'))
    req.onsuccess = () => resolve(req.result)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
  })
}

export async function kbPut(record: KbDocRecord): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('tx failed'))
    tx.objectStore(STORE).put(record)
  })
}

export async function kbListMeta(): Promise<KbDocMeta[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).getAll()
    req.onsuccess = () => {
      const rows = req.result as KbDocRecord[]
      resolve(
        rows.map(({ blob: _b, ...meta }) => meta).sort((a, b) => b.addedAt - a.addedAt),
      )
    }
    req.onerror = () => reject(req.error ?? new Error('read failed'))
  })
}

export async function kbGetBlob(id: string): Promise<Blob | null> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).get(id)
    req.onsuccess = () => {
      const row = req.result as KbDocRecord | undefined
      resolve(row?.blob ?? null)
    }
    req.onerror = () => reject(req.error ?? new Error('get failed'))
  })
}

export async function kbDelete(id: string): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('delete failed'))
    tx.objectStore(STORE).delete(id)
  })
}
