/**
 * Accessors for Web Storage that never throw. Reading `window.localStorage` itself
 * raises SecurityError when the document blocks storage (cookie-blocking, some
 * headless browsers, opaque origins). Callers should use these instead of the
 * raw properties, including when passing `storage:` into another helper.
 */

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  const storage: Storage = {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(key) { return map.has(String(key)) ? map.get(String(key))! : null; },
    key(index) { return [...map.keys()][index] ?? null; },
    removeItem(key) { map.delete(String(key)); },
    setItem(key, value) { map.set(String(key), String(value)); },
  };
  return storage;
}

const localMemory = memoryStorage();
const sessionMemory = memoryStorage();

function openStore(read: () => Storage, fallback: Storage): Storage {
  try {
    const storage = read();
    // Touch a method so a getter-only trap still throws here, not at the caller.
    void storage.getItem;
    return storage;
  } catch {
    return fallback;
  }
}

/** localStorage, or an in-memory fallback that lasts for this page view. Safe on the server. */
export function safeLocalStorage(): Storage {
  if (typeof window === "undefined") return localMemory;
  return openStore(() => window.localStorage, localMemory);
}

/** sessionStorage, or an in-memory fallback that lasts for this page view. Safe on the server. */
export function safeSessionStorage(): Storage {
  if (typeof window === "undefined") return sessionMemory;
  return openStore(() => window.sessionStorage, sessionMemory);
}
