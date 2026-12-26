// 개인 자료는 이 브라우저의 IndexedDB에만 저장한다.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('goal-support', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
let dbp;
const db = () => (dbp ||= open());
export async function get(key) {
  const d = await db();
  return new Promise((ok, no) => { const r = d.transaction('kv').objectStore('kv').get(key); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
}
export async function set(key, value) {
  const d = await db();
  return new Promise((ok, no) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(value, key); t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error); });
}
