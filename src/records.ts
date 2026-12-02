const localKey = 'forma-editor.project.v2';
const originalSiteKey = 'workspace';
const saveError = 'No se pudo guardar en este navegador.';
type Records = Record<string, unknown>;
type Write = (key: string, value: unknown) => void;
let scope = '';
export function requireStorageScope(expected: string) {
  if (expected !== scope) throw new Error('Cambió la cuenta.');
}
export const dbName = () => (scope ? 'forma-account-' + scope : 'forma-editor');
const storageKey = () => (scope ? 'forma-account-' + scope : localKey);
export function useStorageScope(id: string) {
  if (scope === id) return;
  void database?.then((db) => db?.close());
  database = undefined;
  scope = id;
}
export async function clearScopedStorage() {
  if (!scope) return;
  const name = dbName();
  const fallbackKey = storageKey();
  const connection = database;
  const db = await connection;
  db?.close();
  if (database === connection) database = undefined;
  try {
    localStorage.removeItem(fallbackKey);
  } catch {
    /* IndexedDB is the primary cache. */
  }
  if (typeof indexedDB !== 'undefined')
    await new Promise<void>((resolve, reject) => {
      const r = indexedDB.deleteDatabase(name);
      r.onsuccess = () => resolve();
      r.onerror = () => reject(r.error);
      r.onblocked = () =>
        reject(new Error('Cierra las otras pestañas de Forma para borrar la copia local.'));
    });
}
let database: Promise<IDBDatabase | null> | undefined;
function openDatabase() {
  database ??= new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(dbName(), 1);
      request.onupgradeneeded = () => request.result.createObjectStore('projects');
      request.onsuccess = () => {
        const connection = request.result;
        connection.onversionchange = () => {
          connection.close();
          database = undefined;
        };
        resolve(connection);
      };
      request.onerror = request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return database;
}

export function readBrowserStorage(key = storageKey()): Records {
  let data: string | null;
  try {
    data = localStorage.getItem(key);
  } catch {
    return {};
  }
  if (!data) return {};
  try {
    const value = JSON.parse(data);
    return value?.version === 3 && value.records ? value.records : { [originalSiteKey]: value };
  } catch {
    return { legacyError: data };
  }
}

export async function withRecords<T>(
  keys: string[],
  mode: 'readonly' | 'readwrite',
  operation: (records: Records, write: Write) => T,
  indexedOnly = false,
): Promise<T> {
  const fallbackKey = storageKey();
  const db = await openDatabase();
  if (!db) {
    if (indexedOnly) {
      if (mode === 'readonly') return operation({}, () => {});
      throw new Error('Activa el almacenamiento de este navegador para continuar.');
    }
    const run = () => {
      const records = readBrowserStorage(fallbackKey);
      let changed = false;
      const result = operation(records, (key, value) => {
        if (value === undefined) delete records[key];
        else records[key] = value;
        changed = true;
      });
      if (changed) {
        try {
          localStorage.setItem(fallbackKey, JSON.stringify({ version: 3, records }));
        } catch {
          throw new Error(saveError);
        }
      }
      return result;
    };
    const locks = globalThis.navigator?.locks;
    return mode === 'readwrite' && locks ? locks.request(fallbackKey, run) : run();
  }
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('projects', mode);
    const store = tx.objectStore('projects');
    const records: Records = {};
    let remaining = keys.length;
    let result: T;
    for (const key of keys) {
      const request = store.get(key);
      request.onsuccess = () => {
        records[key] = request.result;
        if (--remaining) return;
        try {
          result = operation(records, (name, value) => {
            if (value === undefined) store.delete(name);
            else store.put(value, name);
          });
        } catch (error) {
          reject(error);
          tx.abort();
        }
      };
    }
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () =>
      reject(new Error(mode === 'readonly' ? 'No se pudo abrir el guardado local.' : saveError));
  });
}

export async function recordKeys(prefixes: string[]): Promise<string[]> {
  const fallbackKey = storageKey();
  const db = await openDatabase();
  if (!db)
    return Object.keys(readBrowserStorage(fallbackKey)).filter((k) => prefixes.some((p) => k.startsWith(p)));
  const store = db.transaction('projects').objectStore('projects');
  const groups = await Promise.all(prefixes.map((prefix) => new Promise<string[]>((resolve, reject) => {
    const query = store.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff'));
    query.onsuccess = () => resolve(query.result as string[]);
    query.onerror = () => reject(query.error);
  })));
  return groups.flat();
}

// Remove the obsolete browser credential without opening or migrating any site documents.
export async function clearLegacyPublishingCredential() {
  if (typeof indexedDB === 'undefined') return;
  if (indexedDB.databases && !(await indexedDB.databases()).some((db) => db.name === 'forma-editor')) return;
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('forma-editor');
    request.onupgradeneeded = () => request.transaction?.abort();
    request.onerror = () => request.error?.name === 'AbortError' ? resolve() : reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('projects')) { db.close(); resolve(); return; }
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').delete('publishing:vercel:credential');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}
