const requested = new URL(self.location.href).searchParams.get('release');
importScripts(requested && /^\d+$/.test(requested) ? './release.js?release=' + requested : './release.js');
if (requested && requested !== String(self.MD365_RELEASE)) throw new Error('Release files are not ready yet.');
const scope = self.registration.scope;
const prefix = 'mi-dinero-365-static-';
const cacheName = prefix + 'v' + self.MD365_RELEASE;
const shell = ['./', './index.html', './styles.css', './app.js', './app.js?inicio=28', './release.js', './guide.js', './finance.js', './data.js', './accounts.js', './category-icons.js', './supabase.js', './passkeys.js', './cpa-inbox.js',
  './screens.js', './planning.js', './cash-budget.js', './loan-screens.js', './loans.js', './reflections.js', './manifest.json', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-180.png']
  .map(path => new URL(path, scope).href);
const allowed = new Set(shell);

function releaseAsset(path) {
  const url = new URL(path);
  url.searchParams.set('release', self.MD365_RELEASE);
  return url.href;
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(shell.map(url => new Request(releaseAsset(url), {cache: 'reload', credentials: 'omit'})))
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
  const asset = releaseAsset(request.url);
  event.respondWith(caches.open(cacheName).then(cache =>
    cache.match(asset).then(response => response ||
      fetch(new Request(asset, {cache: 'reload', credentials: 'omit'})))));
});

