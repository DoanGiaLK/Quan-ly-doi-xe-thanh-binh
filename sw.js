const CACHE_NAME = 'doi-xe-tb-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Luôn ưu tiên mạng để dữ liệu Google Sheets luôn mới nhất
  event.respondWith(fetch(event.request));
});
