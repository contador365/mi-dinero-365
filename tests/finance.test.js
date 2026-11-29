import test from 'node:test';
import assert from 'node:assert/strict';
import {cents, monthAfter, movement} from '../finance.js';

const base = {kind: 'debt_payment', description: ' Abono ', occurred_on: '2026-11-29',
  amount: '120.00', interest: '20.00', debt_id: 'deuda-prueba', category_id: 'ignorada'};

test('monto exacto y rechazo de decimales adicionales', () => {
  assert.equal(cents('10.07'), 1007);
  assert.equal(cents('9999999999.99'), 999999999999);
  for (const amount of ['0.001', '-1', '1e3', 'NaN', 'Infinity', '']) assert.throws(() => cents(amount));
});

test('pago de deuda conserva interés y excluye la categoría', () => {
  assert.deepEqual(movement(base), {...base, description: 'Abono', category_id: null});
  assert.throws(() => movement({...base, debt_id: ''}), /deuda/);
  assert.throws(() => movement({...base, interest: '120.01'}), /interés/);
});

test('el gasto normal no lleva capital ni interés', () => {
  assert.deepEqual(movement({...base, kind: 'expense'}), {
    ...base, kind: 'expense', description: 'Abono', debt_id: null, interest: '0'
  });
});

test('el mes cambia de año sin conversión UTC', () => {
  assert.equal(monthAfter('2026-12'), '2027-01-01');
  assert.equal(monthAfter('2028-02'), '2028-03-01');
});

