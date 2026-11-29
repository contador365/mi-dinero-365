import test from 'node:test';
import assert from 'node:assert/strict';
import {currentGrant, loadAccount, summarize, transactionPayload} from '../data.js';

const payment = {movement_type: 'payment', amount: '120.10'};
const base = {kind: 'expense', amount: '20.00', description: ' Compra ', occurred_on: '2026-11-29',
  category: 'Supermercado', spending_type: 'need', savings_goal_id: 'meta-ficticia'};

test('adaptar movimientos a las columnas reales y clasificar los gastos', () => {
  assert.deepEqual(transactionPayload(base), {transaction_type: 'expense', amount: '20.00',
    description: 'Compra', transaction_date: '2026-11-29', category: 'Supermercado', spending_type: 'need', savings_goal_id: null});
  const saving = transactionPayload({...base, kind: 'saving'});
  assert.equal(saving.spending_type, null);
  assert.equal(saving.savings_goal_id, 'meta-ficticia');
  assert.throws(() => transactionPayload({...base, spending_type: ''}), /Clasifica/);
});

test('contar el pago de deuda vinculado una sola vez y excluir cargos del efectivo', () => {
  const transactions = [
    {transaction_type: 'income', amount: '700.00'}, {transaction_type: 'expense', amount: '120.10'},
    {transaction_type: 'saving', amount: '25.01'}
  ];
  assert.deepEqual(summarize(transactions, [
    {...payment, transaction_id: 'registrada'}, payment, {...payment, movement_type: 'interest'}
  ]), {income: 700, expenses: 120.10, saving: 25.01, debt_payments: 120.10, cash_balance: 434.79});
});

test('identificar revocación y vencimiento', () => {
  const now = Date.parse('2026-11-29');
  assert.equal(currentGrant({expires_at: '2026-11-29'}, now), false);
  assert.equal(currentGrant({expires_at: '2026-11-30'}, now), true);
  assert.equal(currentGrant({revoked_at: '2026-11-28'}, now), false);
});

const grant = {id: '1', client_id: 'client', advisor_id: 'self', can_view_budgets: true};
function fixture({active = true, server = true} = {}) {
  const calls = [];
  const api = {
    async list(table, filters) {
      calls.push({table, filters});
      if (table === 'advisor_access') return [grant];
      if (table === 'advisors') return [{user_id: 'self', is_active: active}];
      if (table === 'user_settings') return [{currency: 'USD', show_bible_verses: false}];
      if (table === 'budget_progress') return [{category: 'Vivienda', budget_amount: 200, spent_amount: 0}];
      return [];
    },
    async rpc() { return server; }
  };
  return {api, calls};
}
test('autorización de solo presupuestos consulta únicamente el módulo compartido', async () => {
  const {api, calls} = fixture();
  const account = await loadAccount(api, 'self', 'client', '2026-11');
  assert.equal(account.client, 'client');
  assert.equal(account.access.transactions, false);
  assert.equal(account.access.receipts, false);
  assert.equal(account.budgets[0].amount, 200);
  assert.ok(calls.some(c => c.table === 'budget_progress' && c.filters.user_id === 'eq.client'));
  for (const table of ['cpa_access','goals','reflections','monthly_summary','transactions','debt_progress','categories','bible_verses']) {
    assert.ok(calls.every(c => c.table !== table));
  }
});
test('revocación o desactivación descarta la cuenta compartida', async () => {
  for (const options of [{active: false}, {server: false}]) {
    const {api, calls} = fixture(options);
    const account = await loadAccount(api, 'self', 'client', '2026-11');
    assert.equal(account.client, '');
    assert.equal(account.currency, 'USD');
    assert.ok(calls.some(c => c.table === 'transactions' && c.filters.user_id === 'eq.self'));
    assert.ok(calls.every(c => c.table !== 'bible_verses'));
  }
});
