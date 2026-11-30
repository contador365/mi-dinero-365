import {cents, monthAfter} from './finance.js';

export const permissions = {
  transactions: ['can_view_transactions', 'Movimientos'],
  budgets: ['can_view_budgets', 'Presupuestos'],
  savings: ['can_view_savings', 'Metas de ahorro'],
  debts: ['can_view_debts', 'Deudas'],
  receipts: ['can_view_receipts', 'Recibos']
};

export const currentGrant = (grant, now = Date.now()) =>
  !grant.revoked_at && (!grant.expires_at || Date.parse(grant.expires_at) > now);

export function summarize(transactions, payments) {
  const totals = {income: 0, expenses: 0, credit_expenses: 0, saving: 0, debt_payments: 0};
  const keys = {income: 'income', expense: 'expenses', saving: 'saving'};
  for (const t of transactions) {
    if (!Object.hasOwn(keys, t.transaction_type)) continue;
    const amount = cents(String(t.amount));
    totals[keys[t.transaction_type]] += amount;
    if (t.transaction_type === 'expense' && t.charged_to_debt_id) totals.credit_expenses += amount;
  }
  for (const payment of payments) {
    if (payment.movement_type === 'payment' && !payment.transaction_id) {
      totals.debt_payments += cents(String(payment.amount));
    }
  }
  const {income, expenses, credit_expenses, saving, debt_payments} = totals;
  return {income: income / 100, expenses: expenses / 100, credit_expenses: credit_expenses / 100, saving: saving / 100,
    debt_payments: debt_payments / 100, cash_balance: (income - expenses + credit_expenses - saving - debt_payments) / 100};
}

export function transactionPayload(values) {
  const {kind, amount, description, occurred_on, category, spending_type, savings_goal_id, charged_to_debt_id} = values;
  if (!['income', 'expense', 'saving'].includes(kind) || cents(amount) <= 0 || !category || !occurred_on) {
    throw new Error('Selecciona el tipo, la fecha, la categoría y un importe válido.');
  }
  if (kind === 'expense' && !['need', 'want', 'impulse'].includes(spending_type)) {
    throw new Error('Clasifica el gasto como necesidad, deseo o impulso.');
  }
  return {transaction_type: kind, transaction_date: occurred_on, amount, category, description: description.trim(),
    spending_type: kind === 'expense' ? spending_type : null,
    charged_to_debt_id: kind === 'expense' ? charged_to_debt_id || null : null,
    savings_goal_id: kind === 'saving' ? savings_goal_id || null : null};
}

async function loadProfileDirectory(api, userId, grants, advisorActive) {
  const ids = new Set([userId]);
  if (advisorActive) {
    for (const grant of grants) {
      if (grant.advisor_id === userId && currentGrant(grant)) ids.add(grant.client_id);
    }
  }
  const requested = [...ids];
  const profiles = new Map();
  for (let i = 0; i < requested.length; i += 50) {
    const batch = requested.slice(i, i + 50);
    const rows = await api.list('profiles', {
      select: 'id,full_name', id: 'in.(' + batch.join(',') + ')', order: 'id.asc'
    });
    for (const row of rows) {
      if (ids.has(row.id)) profiles.set(row.id, row.full_name?.trim() || '');
    }
  }
  return profiles;
}

export async function loadAccount(api, userId, selected, month, includeDirectory = false) {
  const [grants, advisors, settings] = await Promise.all([
    api.list('advisor_access', {order: 'granted_at.desc,id.asc'}),
    api.list('advisors', {select: 'user_id,professional_name,is_active', order: 'professional_name.asc,user_id.asc'}),
    api.list('user_settings', {select: 'currency,show_bible_verses', user_id: 'eq.' + userId})
  ]);
  const ownSettings = settings[0] ?? {currency: 'USD', show_bible_verses: true};
  const advisorActive = advisors.some(item => item.user_id === userId && item.is_active);
  const grant = selected && advisorActive ? grants.find(row =>
    row.client_id === selected && row.advisor_id === userId && currentGrant(row)) : null;
  const client = grant ? selected : '';
  const access = Object.fromEntries(Object.entries(permissions).map(([type, [flag]]) => [type, !client || grant[flag] === true]));
  const owned = {user_id: 'eq.' + (client || userId)};
  const first = month + '-01';
  const last = monthAfter(month);
  const forMonth = column => ({...owned, order: column + '.desc,id.desc',
    and: '(' + column + '.gte.' + first + ',' + column + '.lt.' + last + ')'});
  const [tx, debtMoves, categories, budgets, goals, debts, verses, links, profiles, profileNames] = await Promise.all([
    access.transactions ? api.list('transactions', forMonth('transaction_date')) : [],
    access.debts ? api.list('debt_movements', {...forMonth('movement_date'), movement_type: 'eq.payment'}) : [],
    client ? [] : api.list('categories', {or: '(user_id.is.null,user_id.eq.' + userId + ')', order: 'sort_order.asc,name.asc,id.asc'}),
    access.budgets ? api.list('budget_progress', {...owned, budget_month: 'eq.' + first, order: 'category.asc,id.asc'}) : [],
    access.savings ? api.list('savings_goal_progress', {...owned, order: 'name.asc,id.asc'}) : [],
    access.debts ? api.list('debt_progress', {...owned, order: 'name.asc,id.asc'}) : [],
    !client && ownSettings.show_bible_verses ? api.list('bible_verses', {is_active: 'eq.true', order: 'reference.asc,id.asc'}) : [],
    client ? [] : api.list('debt_movements', {...owned, select: 'id,transaction_id,managed_purchase', transaction_id: 'not.is.null', order: 'id.asc'}),
    client ? api.list('profiles', {id: 'eq.' + client, select: 'id,full_name'}) : [],
    !client && includeDirectory ? loadProfileDirectory(api, userId, grants, advisorActive) : new Map()
  ]);
  if (client) {
    const active = await api.rpc('has_advisor_access', {p_client_id: client, p_permission: 'profile'});
    const fresh = await api.list('advisor_access', {id: 'eq.' + grant.id});
    const same = fresh[0] && currentGrant(fresh[0]) &&
      Object.values(permissions).every(([flag]) => fresh[0][flag] === grant[flag]);
    if (!active || !same) return loadAccount(api, userId, '', month, includeDirectory);
  }
  const linkIds = new Set(links.filter(row => !row.managed_purchase).map(row => row.transaction_id));
  const entries = tx.map(row => ({...row, occurred_on: row.transaction_date, kind: row.transaction_type,
    linked: linkIds.has(row.id)}));
  const debtEntries = debtMoves.filter(row => !row.transaction_id).map(row => ({...row,
    occurred_on: row.movement_date, kind: 'debt_payment', description: row.notes || 'Pago de deuda'}));
  const transactions = [...entries, ...debtEntries].sort((a, b) =>
    b.occurred_on.localeCompare(a.occurred_on) || b.id.localeCompare(a.id));
  return {client, access, grants, advisors, advisorActive, settings: ownSettings,
    profileNames, alias: profiles[0]?.full_name?.trim(), currency: client ? null : ownSettings.currency,
    transactions, categories: categories.map(row => ({...row, kind: row.transaction_type})),
    budgets: budgets.map(row => ({...row, amount: row.budget_amount, used: row.spent_amount, name: row.category})),
    goals: goals.map(row => ({...row, target: row.target_amount, saved: row.saved_amount, due_on: row.target_date})),
    debts: debts.map(row => ({...row, principal: row.initial_balance, paid: row.total_paid, balance: row.current_balance})),
    verses, summaries: [summarize(tx, debtMoves)]};
}

