import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../supabase.js';

const config = {url: 'https://example.invalid', key: 'sb_publishable_demo'};
const json = (value, headers) => Response.json(value, {headers});
const tokens = expires_at => ({expires_at, access_token: 'test-token', refresh_token: 'test-refresh', user: {id: 'id-ficticio'}});
const expiry = () => Date.now() / 1000 + 3600;

test('OTP usa el código email y las consultas llevan autorización sin caché', async () => {
  const trace = [];
  const api = createApi(config, async (url, options) => {
    trace.push({url, ...options});
    if (url.endsWith('/otp')) return json({});
    if (url.endsWith('/verify')) return json(tokens(expiry()));
    return json([]);
  });
  await api.sendCode('ejemplo@example.invalid');
  await assert.rejects(api.list('transactions'), {status: 401});
  assert.equal((await api.verify('ejemplo@example.invalid', '123456')).id, 'id-ficticio');
  await api.list('transactions', {user_id: 'eq.id-ficticio'});
  assert.equal(JSON.parse(trace[1].body).type, 'email');
  assert.equal(JSON.parse(trace[1].body).token, '123456');
  assert.equal(trace[2].headers.Authorization, 'Bearer test-token');
  assert.ok(trace.every(request => request.cache === 'no-store' && request.credentials === 'omit'));
});

test('renovación concurrente en una sola solicitud y cierre local aunque falle el servidor', async () => {
  let count = 0;
  const api = createApi(config, async url => {
    if (url.endsWith('/verify')) return json(tokens(0));
    if (url.includes('refresh_token')) {
      count++;
      return json(tokens(expiry()));
    }
    if (url.includes('/logout')) return new Response('{}', {status: 503});
    return json([]);
  });
  await api.verify('ejemplo@example.invalid', '123456');
  await Promise.all([api.list('transactions'), api.list('goals')]);
  assert.equal(count, 1);
  await assert.rejects(api.logout(), {status: 503});
  await assert.rejects(api.list('transactions'), {status: 401});
});

test('paginación sin perder filas y descarga autenticada', async () => {
  const trace = [];
  const api = createApi(config, async (url, options) => {
    trace.push({url, options});
    if (url.endsWith('/verify')) return json(tokens(expiry()));
    if (url.includes('/storage/')) return new Response('prueba');
    const start = Number(new URL(url).searchParams.get('offset'));
    return json(Array.from({length: Math.min(250, 251 - start)}, (_, i) => start + i), {'Content-Range': '* /251'});
  });
  await api.verify('ejemplo@example.invalid', '123456');
  const rows = await api.list('transactions', {order: 'id.asc'});
  assert.equal(rows.length, 251);
  assert.equal(rows.at(-1), 250);
  assert.equal(await (await api.downloadReceipt('titular', 'movimiento')).text(), 'prueba');
  assert.match(trace.at(-1).url, /object\/authenticated\/receipts\/titular\/movimiento\/receipt$/);
  assert.equal(trace.at(-1).options.cache, 'no-store');
});

test('el reintento de alta conserva el identificador de la primera escritura', async () => {
  const trace = [];
  const api = createApi(config, async (url, options) => {
    trace.push({url, options});
    if (url.endsWith('/verify')) return json(tokens(expiry()));
    if (options.method === 'POST') return json([]);
    return json([{id: 'nuevo-id'}]);
  });
  await api.verify('ejemplo@example.invalid', '123456');
  await api.save('goals', {name: 'Meta'}, undefined, 'nuevo-id');
  assert.deepEqual(JSON.parse(trace[1].options.body), {name: 'Meta', id: 'nuevo-id'});
  assert.match(trace[1].options.headers.Prefer, /ignore-duplicates/);
  assert.match(trace[2].url, /id=eq.nuevo-id/);
});

