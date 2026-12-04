export const kinds = {income: 'Ingreso', expense: 'Gasto', saving: 'Ahorro', debt_payment: 'Pago de deuda'};
export const spendingTypes = {need: 'Necesidad', want: 'Deseo', impulse: 'Impulso'};

export const numberLocales = ['es-PR', 'en-US'];

export function moneyFormatter(currency) {
  const decimals = {minimumFractionDigits: 2, maximumFractionDigits: 2};
  let formatter;
  try {
    formatter = new Intl.NumberFormat(numberLocales,
      currency ? {style: 'currency', currency, currencyDisplay: 'code', ...decimals} : decimals);
  } catch {
    formatter = new Intl.NumberFormat(numberLocales, decimals);
  }
  return amount => formatter.format(Number(amount ?? 0));
}

export const dateLabel = date => date?.split('-').reverse().join('/') || '';

export function localDate(date = new Date()) {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}
export function monthAfter(month) {
  const [year, number] = month.split('-').map(Number);
  const date = new Date(0);
  date.setFullYear(year, number, 1);
  return localDate(date);
}
export function cents(value) {
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) throw new Error('Ingresa una cantidad válida con hasta dos decimales.');
  const [whole, decimal = ''] = value.split('.');
  return Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
}

