import {cents} from './finance.js';

export const accountKinds = {checking: 'Cheques', cash: 'Efectivo', savings: 'Ahorros'};
export const globalName = 'Dinero disponible (global)';

export function accountName(accounts, id) {
  return accounts.find(account => account.id === id)?.name || globalName;
}

export function accountLabel(account) {
  return account.name + (account.archived ? ' (archivada)' : '');
}

export function accountChoices(ctx, selected = '') {
  return [['', globalName], ...ctx.moneyAccounts
    .filter(account => !account.archived || account.id === selected)
    .map(account => [account.id, accountLabel(account)])];
}

export function filterByAccount(item, filter, accounts) {
  if (filter === 'all') return true;
  if (filter.startsWith('debt:')) {
    const debt = filter.slice(5);
    return item.debt_id === debt || item.charged_to_debt_id === debt || item.linkedDebts?.includes(debt);
  }
  if (item.charged_to_debt_id) return false;
  const ids = item.kind === 'transfer' ? [item.source_account_id, item.destination_account_id]
    : [item.account_id, ...(item.savings_account_id ? [item.savings_account_id] : [])];
  if (filter === 'global') return ids.some(id => !id);
  if (filter === 'available') return ids.some(id => !id || accounts.some(a => a.id === id && a.kind !== 'savings'));
  if (filter === 'savings') return ids.some(id => accounts.some(a => a.id === id && a.kind === 'savings'));
  return ids.includes(filter);
}

export function accountActivity(transactions, payments, transfers, kinds, opening = 0) {
  const balances = new Map([[null, Math.round(Number(opening) * 100)]]);
  let adjustment = 0;
  const isSavings = id => kinds.get(id) === 'savings';
  function add(id, amount) {
    id = id || null;
    balances.set(id, (balances.get(id) || 0) + amount);
  }
  for (const t of transactions) {
    const amount = cents(String(t.amount));
    if (t.transaction_type === 'income') {
      add(t.account_id, amount);
      if (isSavings(t.account_id)) adjustment -= amount;
    } else if (t.transaction_type === 'saving' || (t.transaction_type === 'expense' && !t.charged_to_debt_id)) {
      add(t.account_id, -amount);
      if (isSavings(t.account_id)) adjustment += amount;
      if (t.savings_account_id) add(t.savings_account_id, amount);
    }
  }
  for (const payment of payments) {
    if (payment.movement_type === 'payment' && !payment.transaction_id) {
      const amount = cents(String(payment.amount));
      add(payment.account_id, -amount);
      if (isSavings(payment.account_id)) adjustment += amount;
    }
  }
  for (const transfer of transfers) {
    const amount = cents(String(transfer.amount));
    add(transfer.source_account_id, -amount);
    add(transfer.destination_account_id, amount);
    if (isSavings(transfer.source_account_id) !== isSavings(transfer.destination_account_id)) {
      adjustment += isSavings(transfer.source_account_id) ? amount : -amount;
    }
  }
  return {balances, adjustment};
}

