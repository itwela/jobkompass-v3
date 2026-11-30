import { parsePending, type PendingQueue } from "./client";

/**
 * Keeps the one pending free resume (payload + ticket) in IndexedDB so a refresh
 * resumes the countdown. IndexedDB rather than sessionStorage because a 5 MB PDF
 * is about 6.7 MB as base64, over the usual 5 MB storage quota.
 *
 * Every call swallows errors: private browsing or a blocked database just means
 * a refresh starts over, which is the behavior without this file.
 */

const DB_NAME = "jobkompass-free-resume";
const STORE = "queue";
const KEY = "pending";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      let value: T | null = null;
      req.onsuccess = () => {
        value = req.result;
      };
      tx.oncomplete = () => {
        db.close();
        resolve(value);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function loadPending(): Promise<PendingQueue | null> {
  return parsePending(await withStore("readonly", (s) => s.get(KEY)));
}

export async function savePending(pending: PendingQueue): Promise<void> {
  await withStore("readwrite", (s) => s.put(pending, KEY));
}

export async function clearPending(): Promise<void> {
  await withStore("readwrite", (s) => s.delete(KEY));
}
