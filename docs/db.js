/* Lịch sử thông báo lưu trên chính điện thoại này. Dùng chung cho trang và service worker. */
const HISTORY_MAX = 60;

function historyStore(mode) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('hoi-chan', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('history', { keyPath: 'at' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('history', mode);
      tx.oncomplete = tx.onabort = () => open.result.close();
      resolve(tx.objectStore('history'));
    };
  });
}

const settle = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Mới nhất đứng đầu. */
async function readHistory() {
  return (await settle((await historyStore('readonly')).getAll())).reverse();
}

async function addHistory(entry) {
  const store = await historyStore('readwrite');
  await settle(store.put(entry));
  const keys = await settle(store.getAllKeys());
  for (const key of keys.slice(0, -HISTORY_MAX)) store.delete(key);
}

async function clearHistory() {
  await settle((await historyStore('readwrite')).clear());
}
