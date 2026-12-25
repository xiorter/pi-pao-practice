// Safe localStorage wrapper with in-memory fallback (for restricted file:// / content:// contexts)
// and guarded JSON helpers so corrupted storage never crashes startup or sync.

function createStorage() {
    let mem = {};
    try {
        localStorage.setItem("_test", "1");
        localStorage.removeItem("_test");
        return localStorage;
    } catch (e) {
        console.warn("localStorage unavailable, using in-memory storage");
        return {
            getItem: (k) => (Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null),
            setItem: (k, v) => {
                mem[k] = String(v);
            },
            removeItem: (k) => {
                delete mem[k];
            },
        };
    }
}

export const storage = createStorage();

export function safeJsonParse(raw, fallback = null) {
    if (typeof raw !== "string" || !raw.trim()) return fallback;
    try {
        return JSON.parse(raw);
    } catch (e) {
        console.warn("Failed to parse JSON:", e);
        return fallback;
    }
}

export function getStorageJSON(key, fallback = {}) {
    return safeJsonParse(storage.getItem(key), fallback);
}

export function setStorageJSON(key, value) {
    storage.setItem(key, JSON.stringify(value));
}
