import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {fileURLToPath} from 'node:url';

const [packageEntry, executablePath] = process.argv.slice(2);
if (!packageEntry) throw new Error('Indica la ruta a playwright-core/index.mjs.');
const {chromium} = await import(pathToFileURL(packageEntry).href);
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.js', import.meta.url))], {
  env: {...process.env, MD365_PORT: '0'}, stdio: ['ignore', 'pipe', 'inherit']
});
let browser;

try {
  const [output] = await once(server.stdout, 'data');
  const local = String(output).trim();
  browser = await chromium.launch({executablePath});
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  const page = await context.newPage();
  page.setDefaultTimeout(8500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  const me = 'a0000000-0000-4000-8000-000000000001';
  const client = 'a0000000-0000-4000-8000-000000000002';
  const entry = {id: 'b0000000-0000-4000-8000-000000000001', user_id: client,
    occurred_on: '2026-11-09', description: 'Ingreso compartido ficticio', kind: 'income', amount: 700, interest: 0};
  const recent = [];
  let granted = true;

  await context.route('https://*.supabase.co/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'Access-Control-Expose-Headers': 'Content-Range'};
    const send = (json, status = 200) => route.fulfill({status, headers, json});
    if (method === 'OPTIONS') return route.fulfill({status: 204, headers});
    if (url.pathname.endsWith('/otp')) {
      assert.equal(req.postDataJSON().email, 'prueba@example.invalid');
      return send({});
    }
    if (url.pathname.endsWith('/verify')) {
      if (req.postDataJSON().token !== '654321') return send({msg: 'Código inválido'}, 403);
      return send({access_token: 'token-ficticio', refresh_token: 'renovacion-ficticia',
        expires_at: Date.now() / 1000 + 600, user: {id: me}});
    }
    if (url.pathname.endsWith('/logout')) return route.fulfill({status: 204, headers});
    assert.equal(req.headers().authorization, 'Bearer token-ficticio');
    const owner = url.searchParams.get('user_id')?.slice(3);
    if (url.pathname.endsWith('/cpa_access')) return send(granted ? [
      {id: 'grant-example', user_id: client, cpa_id: me, label: 'Cuenta ficticia'}
    ] : []);
    if (url.pathname.endsWith('/transactions')) {
      if (method === 'POST') {
        const data = req.postDataJSON();
        assert.equal(data.amount, '70.25');
        assert.equal(data.description, 'Movimiento de prueba');
        recent.push({...data, user_id: me});
        return send([recent.at(-1)], 201);
      }
      return send(owner === client && granted ? [entry] : recent);
    }
    return send([]);
  });

  await page.goto(local);
  await page.getByRole('heading', {name: 'Entra a tu cuenta'}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByLabel('Correo electrónico').fill('prueba@example.invalid');
  await page.getByRole('button', {name: 'Enviarme un código'}).click();
  await page.getByLabel('Código de verificación').fill('111111');
  await page.getByRole('button', {name: 'Entrar', exact: true}).click();
  await page.getByRole('alert').getByText('Código inválido').waitFor();
  await page.getByLabel('Código de verificación').fill('654321');
  await page.getByRole('button', {name: 'Entrar', exact: true}).click();
  await page.getByRole('heading', {name: 'Tu resumen'}).waitFor();
  await page.getByRole('navigation').getByRole('button', {name: 'Movimientos'}).click();
  await page.getByRole('button', {name: 'Nuevo movimiento'}).click();
  await page.getByLabel('Concepto').fill('Movimiento de prueba');
  await page.getByLabel('Importe total').fill('70.25');
  await page.getByRole('button', {name: 'Guardar'}).click();
  await page.getByText('Movimiento de prueba', {exact: true}).waitFor();
  await page.getByRole('navigation').getByRole('button', {name: 'CPA'}).click();
  await page.getByRole('button', {name: 'Ver cuenta'}).click();
  await page.getByText('Ingreso compartido ficticio', {exact: true}).waitFor();
  await page.getByRole('navigation').getByRole('button', {name: 'Movimientos'}).click();
  await page.getByRole('heading', {name: 'Movimientos', exact: true}).waitFor();
  assert.equal(await page.getByRole('button', {name: 'Nuevo movimiento'}).count(), 0);
  granted = false;
  await page.getByRole('navigation').getByRole('button', {name: 'Resumen'}).click();
  await page.getByText('El acceso a esa cuenta fue revocado.').waitFor();
  assert.equal(await page.getByText('Ingreso compartido ficticio', {exact: true}).count(), 0);
  await page.getByRole('button', {name: 'Cerrar sesión'}).click();
  await page.getByRole('heading', {name: 'Entra a tu cuenta'}).waitFor();

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  const cachePaths = await page.evaluate(async () => (await (await caches.open('mi-dinero-365-static-v1')).keys()).map(r => new URL(r.url).pathname));
  assert.ok(cachePaths.length >= 10 && cachePaths.every(path => path.startsWith('/mi-dinero-365/')));
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('heading', {name: 'Entra a tu cuenta'}).waitFor();
  assert.deepEqual(errors, []);
  console.log('Flujo móvil, OTP simulado, movimiento, revocación y reapertura sin conexión verificados.');
} finally {
  if (browser) await browser.close();
  server.kill();
}

