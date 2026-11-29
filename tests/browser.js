import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {pathToFileURL, fileURLToPath} from 'node:url';

const [entry, executablePath] = process.argv.slice(2);
if (!entry) throw new Error('Indica dónde está playwright-core/index.mjs.');
const {chromium} = await import(pathToFileURL(entry).href);
const service = spawn(process.execPath, [fileURLToPath(new URL('./server.js', import.meta.url))], {
  env: {...process.env, MD365_PORT: '0'}, stdio: ['ignore', 'pipe', 'inherit']
});
let browser;
try {
  const [output] = await once(service.stdout, 'data');
  browser = await chromium.launch({executablePath});
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  const calls = [];
  const me = 'a0000000-0000-4000-8000-000000000001';
  const client = 'a0000000-0000-4000-8000-000000000002';
  const debt = 'a0000000-0000-4000-8000-000000000003';
  const tx = [];
  const payments = [];
  const receipts = [];
  let active = true;
  page.on('pageerror', error => errors.push(error.message));
  await context.route('https://*.supabase.co/**', async route => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const table = url.pathname.split('/').at(-1);
    const shared = url.searchParams.get('user_id') === 'eq.' + client;
    calls.push([table, method]);
    const headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'Access-Control-Expose-Headers': 'Content-Range'};
    const send = (json, status = 200) => route.fulfill({json, status, headers});
    if (method === 'OPTIONS' || table === 'logout') return route.fulfill({status: 204, headers});
    if (table === 'otp') return send({});
    if (table === 'verify') return send({user: {id: me}, access_token: 'test', refresh_token: 'test',
      expires_at: Date.now() / 1000 + 1000});
    assert.equal(request.headers().authorization, 'Bearer test');
    if (url.pathname.includes('/storage/v1/')) {
      assert.match(url.pathname, new RegExp(me + '/'));
      return send({});
    }
    if (table === 'advisor_access') return send([{
      id: 'grant', client_id: client, advisor_id: me, can_view_transactions: true,
      revoked_at: active ? null : '2026-11-29'
    }]);
    if (table === 'advisors') return send([{user_id: me, professional_name: 'Asesor ficticio', is_active: true}]);
    if (table === 'user_settings') return send([{currency: 'USD', show_bible_verses: true}]);
    if (table === 'has_advisor_access') return send(active);
    if (table === 'profiles') return send([{full_name: 'Familia ficticia'}]);
    if (table === 'bible_verses') return send([{reference: 'Lucas 14:28', reflection: 'Ejemplo', verse_text: 'Ejemplo', translation: 'Paráfrasis'}]);
    if (table === 'categories') return send([{name: 'Supermercado', transaction_type: 'expense', is_active: true}]);
    if (table === 'debt_progress') return send([{id: debt, name: 'Crédito ficticio', initial_balance: 500,
      current_balance: payments.length ? 400 : 500, total_paid: payments.length ? 100 : 0}]);
    if (table === 'transactions' && method === 'POST') {
      const data = request.postDataJSON();
      assert.equal(data.category, 'Supermercado');
      assert.equal(data.spending_type, 'need');
      assert.equal(data.transaction_type, 'expense');
      tx.push(data);
      return send([data], 201);
    }
    if (table === 'transactions') return send(shared ? [{id: 'shared-record', description: 'Movimiento compartido de prueba',
      transaction_type: 'income', amount: 250, transaction_date: '2026-11-29'}] : tx);
    if (table === 'debt_movements' && method === 'POST') {
      const data = request.postDataJSON();
      assert.equal(data.movement_type, 'payment');
      assert.equal(data.amount, '100');
      payments.push(data);
      return send([data], 201);
    }
    if (table === 'debt_movements') return send(url.searchParams.has('transaction_id') ? [] : payments);
    if (table === 'receipts' && method === 'POST') {
      const data = request.postDataJSON();
      assert.equal(data.transaction_id, tx[0].id);
      assert.equal(data.file_size, 3);
      receipts.push(data);
      return send([data], 201);
    }
    if (table === 'receipts') return send(receipts);
    assert.ok(['budget_progress', 'savings_goal_progress'].includes(table), 'Endpoint inesperado: ' + table);
    return send([]);
  });
  const nav = name => page.getByRole('navigation', {name: 'Secciones'}).getByRole('button', {name});
  await page.goto(String(output).trim());
  await page.getByLabel('Correo electrónico').fill('prueba@example.invalid');
  await page.getByRole('button', {name: 'Enviarme un código'}).click();
  await page.getByLabel('Código de verificación').fill('654321');
  await page.getByRole('button', {name: 'Entrar', exact: true}).click();
  await page.getByRole('heading', {name: 'Tu resumen'}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await nav('Movimientos').click();
  await page.getByRole('button', {name: 'Nuevo movimiento'}).click();
  await page.getByLabel('Categoría').selectOption('Supermercado');
  await page.getByLabel('¿Qué tipo de gasto fue?').selectOption('need');
  await page.getByLabel('Concepto').fill('Compra ficticia');
  await page.getByLabel('Importe').fill('25');
  await page.getByRole('button', {name: 'Guardar'}).click();
  await page.getByText('Compra ficticia', {exact: true}).waitFor();
  await page.getByRole('button', {name: 'Recibos'}).click();
  await page.getByLabel('JPG, PNG o WebP', {exact: false}).setInputFiles({
    name: 'recibo-ficticio.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3])
  });
  await page.getByRole('button', {name: 'Subir recibo'}).click();
  await page.getByText('Recibo guardado.').waitFor();
  await nav('Plan').click();
  await page.getByRole('navigation', {name: 'Tu plan'}).getByRole('button', {name: 'Deudas'}).click();
  await page.getByRole('button', {name: 'Registrar pago'}).click();
  await page.getByLabel('Importe pagado').fill('100');
  await page.getByRole('button', {name: 'Guardar'}).click();
  await page.getByText(/Pendiente.*400/).waitFor();
  await nav('Reflexiones').click();
  await page.getByRole('heading', {name: 'Lucas 14:28'}).waitFor();
  await nav('CPA').click();
  await page.getByRole('button', {name: 'Ver cuenta'}).click();
  await page.getByText('Movimiento compartido de prueba').waitFor();
  await nav('Movimientos').click();
  await page.getByRole('heading', {name: 'Movimientos', exact: true}).waitFor();
  assert.equal(await page.getByRole('button', {name: 'Recibos'}).count(), 0);
  active = false;
  await nav('Resumen').click();
  await page.getByRole('heading', {name: 'Tu resumen'}).waitFor();
  assert.equal(await page.getByText('Movimiento compartido de prueba').count(), 0);
  assert.equal(calls.some(([table]) => table === 'cpa_access'), false);
  await page.getByRole('button', {name: 'Cerrar sesión'}).click();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('heading', {name: 'Entra a tu cuenta'}).waitFor();
  assert.deepEqual(errors, []);
  console.log('PWA móvil verificada con API simulada: OTP, gasto, recibo, pago, reflexión, CPA y modo sin conexión.');
} finally {
  if (browser) await browser.close();
  service.kill();
}

