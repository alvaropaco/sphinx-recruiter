export type Chunk = {
  key: string;
  scope: string;
  stage: number;
  segment: string;
  part: number;
  rate: number;
  offset?: number;
  data: ArrayBuffer;
  createdAt: number;
};

let storage: Promise<IDBDatabase> | undefined;
function database() {
  if (storage) return storage;
  storage = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('sphinx-audio', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('audio', { keyPath: 'key' });
      store.createIndex('scope', 'scope');
      store.createIndex('createdAt', 'createdAt');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { storage = undefined; throw error; });
  return storage;
}

async function execute<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction('audio', mode);
    const request = work(transaction.objectStore('audio'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export const saveChunk = (chunk: Chunk) => execute('readwrite', store => store.put(chunk));
export const removeChunk = (key: string) => execute('readwrite', store => store.delete(key));
export const loadChunks = (scope: string): Promise<Chunk[]> => execute('readonly', store => store.index('scope').getAll(scope));
export const checkDisk = (scope: string) => execute('readonly', store => store.index('scope').count(scope));

export async function purgeOldChunks() {
  const db = await database();
  const transaction = db.transaction('audio', 'readwrite');
  const request = transaction.objectStore('audio').index('createdAt').openCursor(IDBKeyRange.upperBound(Date.now() - 24 * 3600_000));
  request.onsuccess = () => {
    const cursor = request.result;
    if (cursor) { cursor.delete(); cursor.continue(); }
  };
}
