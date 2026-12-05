// Change the cache version whenever the published app files change.
const cacheName = 'mi-dinero-365-static-v25';
const scope = self.registration.scope;
const prefix = 'mi-dinero-365-static-';
const shell = ['./', './index.html', './styles.css', './app.js', './guide.js', './finance.js', './data.js', './accounts.js', './category-icons.js', './supabase.js', './passkeys.js',
  './screens.js', './planning.js', './loan-screens.js', './loans.js', './reflections.js', './manifest.json', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-180.png']
  .map(path => new URL(path, scope).href);
const allowed = new Set(shell);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(shell.map(url => new Request(url, {cache: 'reload', credentials: 'omit'})))
  ).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(prefix) && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !allowed.has(request.url) ||
      request.headers.has('authorization') || request.headers.has('apikey')) return;
  event.respondWith(caches.open(cacheName).then(cache =>
    cache.match(request.url).then(response => response ||
      fetch(new Request(request, {credentials: 'omit'})))));
});

