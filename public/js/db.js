// db.js — toda la persistencia local vive aquí (IndexedDB).
// Dos almacenes: "cards" (vocabulario + estado de repetición espaciada)
// y "meta" (nivel del usuario, racha, contadores).

const DB_NAME = "liz-rod-db";
const DB_VERSION = 1;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains("cards")) {
        const store = db.createObjectStore("cards", { keyPath: "word" });
        store.createIndex("dueDate", "dueDate");
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(storeName, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const result = fn(store);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
  });
}

const DB = {
  async upsertCard(card) {
    return withStore("cards", "readwrite", (store) => store.put(card));
  },

  async getCard(word) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("cards", "readonly");
      const req = tx.objectStore("cards").get(word);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },

  async getAllCards() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("cards", "readonly");
      const req = tx.objectStore("cards").getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  },

  async getDueCards() {
    const all = await DB.getAllCards();
    const now = Date.now();
    return all.filter((c) => !c.dueDate || c.dueDate <= now);
  },

  async getWeakWords(limit = 5) {
    const all = await DB.getAllCards();
    return all
      .filter((c) => (c.timesWrong || 0) > 0)
      .sort((a, b) => (b.timesWrong || 0) - (a.timesWrong || 0))
      .slice(0, limit)
      .map((c) => c.word);
  },

  async setMeta(key, value) {
    return withStore("meta", "readwrite", (store) => store.put({ key, value }));
  },

  async getMeta(key, fallback = null) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("meta", "readonly");
      const req = tx.objectStore("meta").get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : fallback);
      req.onerror = () => reject(req.error);
    });
  },
};

window.DB = DB;
