export const kinds = {income: 'Ingreso', expense: 'Gasto', debt_payment: 'Pago de deuda'};
export const money = amount => new Intl.NumberFormat('es-BO', {style: 'currency', currency: 'BOB'}).format(Number(amount ?? 0));
export const dateLabel = date => date?.split('-').reverse().join('/') || '';
export function localDate(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
export function monthAfter(month) {
  const [year, number] = month.split('-').map(Number);
  return localDate(new Date(year, number, 1));
}
export function cents(value) {
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) throw new Error('Ingresa un importe válido con hasta dos decimales.');
  const [whole, decimal = ''] = value.split('.');
  return Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
}
export function movement(fields) {
  const {kind, amount, description, occurred_on, category_id, debt_id} = fields;
  if (!Object.hasOwn(kinds, kind) || !description.trim() || !occurred_on || cents(amount) <= 0) {
    throw new Error('Completa la fecha, el concepto y el importe.');
  }
  const interest = kind === 'debt_payment' ? fields.interest || '0' : '0';
  if (cents(interest) > cents(amount)) throw new Error('El interés supera el importe del pago.');
  if (kind === 'debt_payment' && !debt_id) throw new Error('Selecciona una deuda.');
  return {kind, amount, interest, occurred_on, description: description.trim(),
    category_id: kind === 'debt_payment' ? null : category_id || null,
    debt_id: kind === 'debt_payment' ? debt_id : null};
}

