const DB_NAME = 'saddle-handles-db';
const DB_VERSION = 1;
const STORE_NAME = 'handles';

export type HandlePermissionState = 'granted' | 'prompt' | 'denied';

function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveProjectHandle(
  projectId: string,
  handle: FileSystemDirectoryHandle,
): Promise<void> {
  const db = await openHandlesDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to store handle'));
    });
  } finally {
    db.close();
  }
}

export async function loadProjectHandle(
  projectId: string,
): Promise<FileSystemDirectoryHandle | null> {
  const db = await openHandlesDb();
  try {
    return await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(projectId);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to load handle'));
    });
  } finally {
    db.close();
  }
}

export async function deleteProjectHandle(projectId: string): Promise<void> {
  const db = await openHandlesDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete handle'));
    });
  } finally {
    db.close();
  }
}

export async function clearAllProjectHandles(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openHandlesDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear handles'));
    });
  } finally {
    db.close();
  }
}

export async function queryHandlePermission(
  handle: FileSystemDirectoryHandle,
): Promise<HandlePermissionState> {
  const h = handle as unknown as {
    queryPermission?: (desc: { mode: 'readwrite' }) => Promise<HandlePermissionState>;
  };
  if (typeof h.queryPermission !== 'function') {
    return 'granted';
  }
  return h.queryPermission({ mode: 'readwrite' });
}

export async function requestHandlePermission(
  handle: FileSystemDirectoryHandle,
): Promise<HandlePermissionState> {
  const h = handle as unknown as {
    requestPermission?: (desc: { mode: 'readwrite' }) => Promise<HandlePermissionState>;
  };
  if (typeof h.requestPermission !== 'function') {
    return 'granted';
  }
  return h.requestPermission({ mode: 'readwrite' });
}
