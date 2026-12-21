/* 잠긴 본체(.bin)는 이름에 내용 지문이 있어 한 번만 받고, 나머지는 새것을 먼저 받는다. 저장되는 것도 잠긴 그대로다 */
const C = 'tw-lock-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  const u = e.request.url; if (e.request.method !== 'GET' || !u.startsWith(self.registration.scope)) return;
  const bin = /\.bin$/.test(u);
  const net = () => fetch(e.request).then(async r => { if (r.status === 200) { const c = r.clone(), k = await caches.open(C); if (bin) for (const q of await k.keys()) if (/\.bin$/.test(q.url) && q.url !== u) await k.delete(q); await k.put(e.request, c).catch(() => {}); } return r; });
  const old = () => caches.match(e.request, { ignoreSearch: true });
  e.respondWith(bin ? old().then(r => r || net()) : net().catch(() => old().then(r => r || Response.error())));
});
