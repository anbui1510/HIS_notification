/* Chỉ để nhận thông báo đẩy. Cố ý không lưu đệm trang: mở app luôn là bản mới nhất. */
importScripts('db.js');

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    /* dùng câu mặc định bên dưới */
  }
  const title = data.title || 'Có phiếu mời hội chẩn';
  const body = data.body || 'Mở webapp của bệnh viện để xem.';
  const urgent = (data.items || []).some((item) => item.urgent === true);
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, {
        body,
        icon: 'icons/icon-192.png',
        badge: 'icons/badge-96.png',
        tag: data.tag || 'hoi-chan',
        renotify: true,
        requireInteraction: urgent,
        vibrate: urgent ? [400, 150, 400, 150, 800] : [200, 100, 200],
        timestamp: data.at || Date.now(),
      }),
      addHistory({ at: Date.now(), kind: data.kind || 'notice', title, body, items: data.items || [] })
        .catch(() => undefined)
        .then(() => self.clients.matchAll({ type: 'window' }))
        .then((list) => list.forEach((client) => client.postMessage('history'))),
    ]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window' })
      .then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('./'))),
  );
});
