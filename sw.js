// 앱 파일을 저장해 두고 오프라인에서도 연다. 저장소에 새 파일이 올라오면 전체를 받아 한꺼번에 교체한다.
import { dayScore, remindersFor, ymd } from './core.js';
import { get } from './store.js';

const CACHE = 'goal-support-shell';
const SHELL = ['./', 'style.css', 'app.js', 'core.js', 'store.js', 'drive.js', 'native.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/badge.png'];
const same = (a, b) => { const x = new Uint8Array(a), y = new Uint8Array(b); return x.length === y.length && x.every((v, i) => v === y[i]); };

let running;
const refresh = () => (running ||= doRefresh().finally(() => { running = null; }));
async function doRefresh() {
  const cache = await caches.open(CACHE);
  const fresh = await Promise.all(SHELL.map((u) => fetch(u, { cache: 'no-cache' })));
  if (fresh.some((r) => !r.ok || r.redirected)) throw new Error('앱 파일을 받지 못했습니다.');
  let first = false, changed = false;
  for (let i = 0; i < SHELL.length; i++) {
    const old = await cache.match(SHELL[i]);
    if (!old) { first = i === 0; changed = true; break; }
    if (!same(await old.arrayBuffer(), await fresh[i].clone().arrayBuffer())) { changed = true; break; }
  }
  if (!changed) return;
  await Promise.all(SHELL.map((u, i) => cache.put(u, fresh[i])));
  if (!first) for (const c of await clients.matchAll({ includeUncontrolled: true })) c.postMessage({ type: 'updated' });
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(refresh()); });
self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));
self.addEventListener('message', (e) => { if (e.data?.type === 'check') e.waitUntil(refresh().catch(() => {})); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const scope = new URL(registration.scope);
  if (e.request.mode === 'navigate' && url.pathname !== scope.pathname && url.pathname !== scope.pathname + 'index.html') return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});

// 안드로이드 크롬이 가끔 깨워 줄 때 남은 목표를 알린다. 시각은 보장되지 않는 보조 기능이다.
self.addEventListener('periodicsync', (e) => {
  if (e.tag !== 'daily') return;
  e.waitUntil((async () => {
    await refresh().catch(() => {});
    const st = await get('state');
    if (!st) return;
    const s = dayScore(st, ymd()), left = s.due - s.done;
    if (left > 0 && remindersFor(st, ymd()).length) await registration.showNotification('오늘 남은 목표가 있어요', { body: `${left}개를 더 하면 오늘 목표를 모두 달성해요.`, tag: 'daily', icon: 'icons/icon-192.png', badge: 'icons/badge.png' });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { gid, date } = e.notification.data || {};
  const done = e.action === 'done' && gid;
  e.waitUntil((async () => {
    const [c] = await clients.matchAll({ type: 'window' });
    if (c) { if (done) c.postMessage({ type: 'done', gid, date }); return c.focus(); }
    return clients.openWindow(done ? `./?done=${encodeURIComponent(gid)}&date=${date}` : './');
  })());
});
