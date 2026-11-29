import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, access} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

test('El worker cachea solo archivos públicos del directorio del proyecto', async () => {
  const listeners = {};
  const files = [];
  const scope = 'https://example.invalid/mi-dinero-365/';
  const cache = {
    addAll: requests => files.push(...requests.map(request => request.url)),
    match: async url => 'asset:' + url
  };
  const worker = {registration: {scope}, skipWaiting: async () => {}, addEventListener: (type, handler) => listeners[type] = handler};
  runInNewContext(await readFile(new URL('../sw.js', import.meta.url), 'utf8'), {
    self: worker, caches: {open: async () => cache}, Request, URL
  });
  let install;
  listeners.install({waitUntil: promise => install = promise});
  await install;
  assert.ok(files.includes(scope));
  for (const url of files) {
    assert.ok(url.startsWith(scope));
    const file = url.slice(scope.length);
    if (file) await access(new URL('../' + file, import.meta.url));
  }
  for (const file of ['app.js', 'data.js', 'planning.js', 'screens.js', 'manifest.json']) assert.ok(files.includes(scope + file));
  const cases = [
    new Request('https://example.supabase.co/rest/v1/transactions'),
    new Request('https://example.supabase.co/auth/v1/otp', {method: 'POST'}),
    new Request('https://example.supabase.co/storage/v1/object/authenticated/receipts/owner/transaction/receipt'),
    new Request(scope + 'api/transactions'),
    new Request(scope + '?token=ficticio'),
    new Request(scope + 'app.js', {headers: {Authorization: 'Bearer ficticio'}}),
    new Request(scope + 'app.js', {method: 'POST'})
  ];
  for (const request of cases) listeners.fetch({request, respondWith: () => assert.fail(request.url)});
  let intercepted;
  listeners.fetch({request: new Request(scope + 'app.js'), respondWith: promise => intercepted = promise});
  assert.equal(await intercepted, 'asset:' + scope + 'app.js');
});

test('Manifiesto e iconos instalables con rutas relativas y tamaños correctos', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.scope, './');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    const png = await readFile(new URL('../' + icon.src, import.meta.url));
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), icon.sizes);
  }
});

