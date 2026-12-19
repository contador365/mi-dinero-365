import {cents, monthAfter, spendingTypes, localDate} from './finance.js';
import {accountActivity} from './accounts.js';

export const permissions = {
  transactions: ['can_view_transactions', 'Transacciones'],
  budgets: ['can_view_budgets', 'Presupuestos'],
  savings: ['can_view_savings', 'Metas de ahorro'],
  debts: ['can_view_debts', 'Deudas'],
  receipts: ['can_view_receipts', 'Recibos']
};

export const currentGrant = (grant, now = Date.now()) =>
  !grant.revoked_at && (!grant.expires_at || Date.parse(grant.expires_at) > now);

function linkedPaymentAmounts(links) {
  const amounts = new Map();
  for (const link of links) {
    if (link.movement_type === 'payment') {
      amounts.set(link.transaction_id, (amounts.get(link.transaction_id) ?? 0) + cents(String(link.amount)));
    }
  }
  return amounts;
}

function linkedPaymentPortion(movement, amount, linkedPayments) {
  if (movement.charged_to_debt_id) return 0;
  return Math.min(amount, linkedPayments.get(movement.id) ?? 0);
}

function expenseCents(movement, linkedPayments) {
  if (movement.transaction_type !== 'expense') return 0;
  const amount = cents(String(movement.amount));
  return amount - linkedPaymentPortion(movement, amount, linkedPayments);
}

export function summarizeSpendingTypes(transactions, linkedPayments = new Map()) {
  const classes = Object.keys(spendingTypes);
  const amounts = Object.fromEntries(classes.map(key => [key, 0]));
  let total = 0;
  for (const movement of transactions) {
    const expense = expenseCents(movement, linkedPayments);
    total += expense;
    if (Object.hasOwn(amounts, movement.spending_type)) amounts[movement.spending_type] += expense;
  }
  return classes.map(key => ({key, amount: amounts[key] / 100, share: total ? amounts[key] / total : 0}));
}

export function summarize(transactions, payments, linkedPayments = new Map(), kinds = new Map(), transfers = []) {
  const totals = {income: 0, expenses: 0, credit_expenses: 0, saving: 0, debt_payments: 0};
  const keys = {income: 'income', expense: 'expenses', saving: 'saving'};
  for (const t of transactions) {
    if (!Object.hasOwn(keys, t.transaction_type)) continue;
    const amount = cents(String(t.amount));
    const payment = t.transaction_type === 'expense' ? linkedPaymentPortion(t, amount, linkedPayments) : 0;
    totals[keys[t.transaction_type]] += amount - payment;
    totals.debt_payments += payment;
    if (t.transaction_type === 'expense' && t.charged_to_debt_id) totals.credit_expenses += amount;
  }
  for (const payment of payments) {
    if (payment.movement_type === 'payment' && !payment.transaction_id) {
      totals.debt_payments += cents(String(payment.amount));
    }
  }
  const {income, expenses, credit_expenses, saving, debt_payments} = totals;
  const cashExpenses = expenses - credit_expenses;
  const {adjustment} = kinds.size ? accountActivity(transactions, payments, transfers, kinds) : {adjustment: 0};
  return {income: income / 100, expenses: expenses / 100, credit_expenses: credit_expenses / 100, saving: saving / 100,
    spending_balance: (income - expenses) / 100,
    cash_expenses: cashExpenses / 100, debt_payments: debt_payments / 100,
    cash_balance: (income - cashExpenses - saving - debt_payments + adjustment) / 100,
    ...(adjustment ? {account_adjustment: adjustment / 100} : {})};
}

const toCents = value => Math.round(Number(value ?? 0) * 100);
const cashKeys = ['income', 'expenses', 'debt_payments', 'credit_expenses', 'saving', 'cash_balance'];

export function cardPaymentPreview(transactions, payments, links, debts, start = '') {
  const cards = new Map(debts.filter(debt => debt.debt_type === 'credit_card')
    .map(debt => [debt.id, {charges: 0, paid: 0}]));
  let charges = 0;
  const linkedCash = new Map();
  for (const transaction of transactions) {
    if (transaction.transaction_type !== 'expense' || transaction.transaction_date < start) continue;
    const amount = toCents(transaction.amount);
    if (!transaction.charged_to_debt_id) linkedCash.set(transaction.id, amount);
    else if (cards.has(transaction.charged_to_debt_id)) {
      cards.get(transaction.charged_to_debt_id).charges += amount;
      charges += amount;
    }
  }
  for (const payment of payments) {
    if (payment.movement_type !== 'payment' || payment.transaction_id || payment.movement_date < start) continue;
    const card = cards.get(payment.debt_id);
    if (card) card.paid += toCents(payment.loan_principal ?? payment.amount);
  }
  for (const payment of links) {
    const available = linkedCash.get(payment.transaction_id);
    if (payment.movement_type !== 'payment' || !available) continue;
    const applied = Math.min(available, toCents(payment.amount));
    linkedCash.set(payment.transaction_id, available - applied);
    const card = cards.get(payment.debt_id);
    if (card) card.paid += Math.min(applied, toCents(payment.loan_principal ?? payment.amount));
  }
  const remaining = [...cards.values()].reduce((total, card) => total + Math.max(0, card.charges - card.paid), 0);
  return {charges: charges / 100, covered: (charges - remaining) / 100, remaining: remaining / 100};
}

export function carryCash(opening, periods, priorNet = 0) {
  const anchor = opening?.start_month.slice(0, 7);
  const covered = anchor ? periods.filter(period => period.month >= anchor) : periods;
  const movement = Object.fromEntries(cashKeys.map(key => [
    key, covered.reduce((sum, period) => sum + toCents(period[key]), 0) / 100
  ]));
  const adjustment = covered.reduce((sum, period) => sum + toCents(period.account_adjustment), 0);
  if (adjustment) movement.account_adjustment = adjustment / 100;
  const initial = anchor && covered.length ? toCents(opening.amount) + toCents(priorNet) : null;
  const start = covered[0]?.month;
  return {opening, movement, start, carried: Boolean(anchor && start && start > anchor),
    initial: initial === null ? null : initial / 100,
    ending: initial === null ? null : (initial + toCents(movement.cash_balance)) / 100};
}

async function loadCashReport(api, owned, opening, periods, linkedPayments, kinds) {
  const first = periods[0].month + '-01';
  let net = 0;
  if (opening && opening.start_month < first) {
    const earlier = column => ({...owned, order: column + '.asc,id.asc',
      and: '(' + column + '.gte.' + opening.start_month + ',' + column + '.lt.' + first + ')'});
    const [transactions, payments, transfers] = await Promise.all([
      api.list('transactions', {...earlier('transaction_date'),
        select: 'id,transaction_date,transaction_type,amount,charged_to_debt_id,account_id'}),
      api.list('debt_movements', {...earlier('movement_date'),
        select: 'id,movement_date,movement_type,amount,transaction_id,account_id', movement_type: 'eq.payment'}),
      kinds.size ? api.list('account_transfers', earlier('transfer_date')) : []
    ]);
    net = summarize(transactions, payments, linkedPayments, kinds, transfers).cash_balance;
  }
  return carryCash(opening, periods, net);
}

function monthGroups(rows, dateKey) {
  const groups = new Map();
  for (const row of rows) {
    const key = row[dateKey].slice(0, 7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

export function yearFlow(year, transactions, payments, linkedPayments = new Map(), kinds = new Map(), transfers = []) {
  const transactionsByMonth = monthGroups(transactions, 'transaction_date');
  const paymentsByMonth = monthGroups(payments, 'movement_date');
  const transfersByMonth = monthGroups(transfers, 'transfer_date');
  return Array.from({length: 12}, (_, index) => {
    const month = year + '-' + String(index + 1).padStart(2, '0');
    return {month, ...summarize(transactionsByMonth.get(month) || [], paymentsByMonth.get(month) || [], linkedPayments, kinds, transfersByMonth.get(month) || [])};
  });
}

const categoryKey = name => name.trim().toLocaleLowerCase('es');

export function budgetComparison(budgets, transactions, canReadActual, linkedPayments = new Map(), plannedIncome = null) {
  const categories = new Map();
  const getCategory = name => {
    const key = categoryKey(name);
    if (!categories.has(key)) categories.set(key, {name: name.trim(), planned: null, actual: 0});
    return categories.get(key);
  };
  for (const budget of budgets) {
    const row = getCategory(budget.category);
    row.planned = (row.planned ?? 0) + cents(String(budget.budget_amount));
  }
  let income = 0;
  if (canReadActual) {
    for (const movement of transactions) {
      if (movement.transaction_type === 'income') income += cents(String(movement.amount));
      const expense = expenseCents(movement, linkedPayments);
      if (expense) getCategory(movement.category).actual += expense;
    }
  }

  const totals = {planned: 0, actual: 0, unplanned: 0};
  const rows = [...categories.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')).map(row => {
    if (row.planned === null) totals.unplanned += row.actual;
    else {
      totals.planned += row.planned;
      totals.actual += row.actual;
    }
    return {name: row.name, planned: row.planned === null ? null : row.planned / 100,
      actual: canReadActual ? row.actual / 100 : null,
      remaining: canReadActual && row.planned !== null ? (row.planned - row.actual) / 100 : null};
  });
  const hasBudget = rows.some(row => row.planned !== null);
  const actual = totals.actual + totals.unplanned;
  return {rows, hasBudget, planned: totals.planned / 100,
    actual: canReadActual ? actual / 100 : null,
    unplanned: canReadActual ? totals.unplanned / 100 : null,
    remaining: canReadActual && hasBudget ? (totals.planned - actual) / 100 : null,
    plannedBalance: canReadActual && hasBudget ? ((plannedIncome === null ? income : Math.round(plannedIncome * 100)) - totals.planned) / 100 : null};
}

export function compareIncomePlans(plans, transactions, canReadActual) {
  const months = new Set(plans.map(row => row.budget_month.slice(0, 7)));
  const expectedCents = plans.reduce((sum, row) => sum + cents(String(row.amount)), 0);
  const actualCents = canReadActual ? transactions.reduce((sum, row) =>
    row.transaction_type === 'income' && months.has(row.transaction_date.slice(0, 7))
      ? sum + cents(String(row.amount)) : sum, 0) : null;
  return {months: months.size, expected: months.size ? expectedCents / 100 : null,
    actual: months.size && actualCents !== null ? actualCents / 100 : null,
    variance: months.size && actualCents !== null ? (actualCents - expectedCents) / 100 : null};
}
function budgetLoanPayments(transactions, payments, links, rules, debts) {
  const loans = new Set(debts.filter(debt => debt.debt_type !== 'credit_card').map(debt => debt.id));
  const categories = new Map(rules.filter(rule => loans.has(rule.debt_id))
    .map(rule => [rule.debt_id, rule.category]));
  if (!categories.size) return [];

  const applied = [];
  const record = (payment, amount) => {
    const category = categories.get(payment.debt_id);
    if (category && amount > 0) {
      applied.push({transaction_type: 'expense', category, amount: (amount / 100).toFixed(2)});
    }
  };

  for (const payment of payments) {
    if (payment.movement_type === 'payment' && !payment.transaction_id && !payment.managed_purchase) {
      record(payment, cents(String(payment.amount)));
    }
  }

  const available = new Map(transactions
    .filter(row => row.transaction_type === 'expense' && !row.charged_to_debt_id)
    .map(row => [row.id, cents(String(row.amount))]));
  for (const link of links) {
    if (link.movement_type !== 'payment' || link.managed_purchase || !available.has(link.transaction_id)) continue;
    const remaining = available.get(link.transaction_id);
    const amount = Math.min(remaining, cents(String(link.amount)));
    available.set(link.transaction_id, remaining - amount);
    record(link, amount);
  }
  return applied;
}
function budgetActualAdditions(transactions, payments, links, rules, debts) {
  const additions = budgetLoanPayments(transactions, payments, links, rules, debts);
  const cards = new Set(debts.filter(debt => debt.debt_type === 'credit_card').map(debt => debt.id));
  const cardCategories = new Map(rules.filter(link => cards.has(link.debt_id))
    .map(link => [link.debt_id, link.category]));
  const goalCategories = new Map(rules.filter(link => link.savings_goal_id)
    .map(link => [link.savings_goal_id, link.category]));

  function add(category, amount) {
    if (category && Number(amount) > 0) {
      additions.push({transaction_type: 'expense', category, amount});
    }
  }

  for (const payment of payments) {
    if (payment.movement_type === 'payment' && !payment.transaction_id) {
      add(cardCategories.get(payment.debt_id), payment.budget_prior_debt_amount);
    }
  }

  for (const transaction of transactions) {
    if (transaction.transaction_type === 'saving') {
      add(goalCategories.get(transaction.savings_goal_id), transaction.amount);
    }
  }
  return additions;
}

async function loadAnnualReport(api, owned, access, year, links, accounts, debtRows, cashOpeningRows, loanRules) {
  const start = year + '-01-01';
  const end = (Number(year) + 1) + '-01-01';
  const range = column => ({
    ...owned,
    order: column + '.asc,id.asc',
    and: '(' + column + '.gte.' + start + ',' + column + '.lt.' + end + ')'
  });

  const [transactions, payments, budgets, inheritedLinks, incomePlans, moneyAccounts, debts, cashOpenings] = await Promise.all([
    access.transactions ? api.list('transactions', {
      ...range('transaction_date'),
      select: 'id,transaction_date,transaction_type,category,amount,charged_to_debt_id,account_id'
    }) : [],
    access.transactions && access.debts ? api.list('debt_movements', {
      ...range('movement_date'),
      select: 'id,movement_date,movement_type,amount,transaction_id,account_id,debt_id,loan_principal,managed_purchase,budget_prior_debt_amount',
      movement_type: 'eq.payment'
    }) : [],
    access.budgets ? api.rpc('budget_schedule', {
      p_user_id: owned.user_id.slice(3),
      p_month: year + '-01-01',
      p_annual: true
    }) : [],
    links,
    access.budgets ? api.list('monthly_income_plans', {
      ...range('budget_month'),
      select: 'id,budget_month,amount'
    }) : [],
    accounts,
    debtRows,
    cashOpeningRows
  ]);

  const linkedPayments = linkedPaymentAmounts(inheritedLinks);
  const kinds = new Map(moneyAccounts.map(row => [row.id, row.kind]));
  const transfers = moneyAccounts.length ? await api.list('account_transfers', range('transfer_date')) : [];
  const incomePlanReport = compareIncomePlans(incomePlans, transactions, access.transactions);
  const plannedIncome = incomePlanReport.months === 12 ? incomePlanReport.expected : null;
  const loanPayments = budgetActualAdditions(transactions, payments, inheritedLinks, loanRules, debts);

  return {
    incomePlanReport,
    summary: summarize(transactions, payments, linkedPayments, kinds, transfers),
    monthlyFlow: yearFlow(year, transactions, payments, linkedPayments, kinds, transfers),
    cardPayment: cardPaymentPreview(transactions, payments, inheritedLinks, debts, cashOpenings[0]?.start_month),
    budgetReport: budgetComparison(
      budgets,
      [...transactions, ...loanPayments],
      access.transactions,
      linkedPayments,
      plannedIncome
    )
  };
}

export function transactionPayload(values) {
  const {kind, amount, description, occurred_on, category, spending_type, savings_goal_id, charged_to_debt_id} = values;
  if (!['income', 'expense', 'saving'].includes(kind) || cents(amount) <= 0 || !category || !occurred_on) {
    throw new Error('Selecciona el tipo, la fecha, la categoría y una cantidad válida.');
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

async function loadBalances(api, owned, opening, kinds) {
  const today = localDate();
  if (opening && opening.start_month > today) return new Map();
  const throughToday = column => ({...owned, order: column + '.asc,id.asc',
    ...(opening ? {and: '(' + column + '.gte.' + opening.start_month + ',' + column + '.lte.' + today + ')'}
      : {[column]: 'lte.' + today})});
  const [tx, payments, transfers] = await Promise.all([
    api.list('transactions', {...throughToday('transaction_date'),
      select: 'id,transaction_type,amount,charged_to_debt_id,account_id,savings_account_id'}),
    api.list('debt_movements', {...throughToday('movement_date'), movement_type: 'eq.payment',
      select: 'id,movement_type,amount,account_id,transaction_id'}),
    kinds.size ? api.list('account_transfers', throughToday('transfer_date')) : []
  ]);
  return accountActivity(tx, payments, transfers, kinds, opening?.amount).balances;
}

export async function loadAccount(api, userId, selected, month, includeDirectory = false, reportYear = null, includeCash = false, detailYear = null, includeBalances = false, includeLoans = false) {
  const [grants, advisors, settings] = await Promise.all([
    api.list('advisor_access', {order: 'granted_at.desc,id.asc'}),
    api.list('advisors', {select: 'user_id,professional_name,is_active', order: 'professional_name.asc,user_id.asc'}),
    api.list('user_settings', {select: 'currency,show_bible_verses,detailed_accounts', user_id: 'eq.' + userId})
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
  const transactionFirst = detailYear ? detailYear + '-01-01' : first;
  const transactionLast = detailYear ? (Number(detailYear) + 1) + '-01-01' : last;
  const transactionPeriod = column => ({...owned, order: column + '.desc,id.desc',
    and: '(' + column + '.gte.' + transactionFirst + ',' + column + '.lt.' + transactionLast + ')'});
  const linkedMoves = access.transactions && access.debts ? api.list('debt_movements', {
    ...owned, select: 'id,transaction_id,managed_purchase,movement_type,amount,debt_id,loan_principal,loan_interest,loan_insurance,loan_property_tax,loan_other_fees', transaction_id: 'not.is.null',
    managed_purchase: 'eq.false', order: 'id.asc'
  }) : [];
  const accounts = access.transactions ? api.list('money_accounts', {...owned, order: 'name.asc,id.asc'}) : [];
  const periodTransfers = Promise.resolve(accounts).then(rows =>
    rows.length ? api.list('account_transfers', transactionPeriod('transfer_date')) : []);
  const debtRows = access.debts ? api.list('debt_progress', {...owned, order: 'name.asc,id.asc'}) : [];
  const budgetLoanLinksRequest = client ? Promise.resolve([]) : api.list('budget_loan_links', {
    ...owned, select: 'category_key,category,debt_id,savings_goal_id', order: 'category_key.asc'
  });
  const cashOpeningRows = (includeCash || includeBalances) && access.transactions && access.debts ? api.list('cash_openings',
    {...owned, select: 'id,start_month,amount', order: 'id.asc'}) : [];
  const [tx, debtMoves, categories, budgets, goals, debts, verses, links, profiles, profileNames, annual, incomePlans, cashOpenings, moneyAccounts, transfers] = await Promise.all([
    access.transactions ? api.list('transactions', transactionPeriod('transaction_date')) : [],
    access.debts ? api.list('debt_movements', {...transactionPeriod('movement_date'), movement_type: 'eq.payment'}) : [],
    client ? [] : api.list('categories', {or: '(user_id.is.null,user_id.eq.' + userId + ')', order: 'sort_order.asc,name.asc,id.asc'}),
    access.budgets ? api.rpc('budget_schedule', {
      p_user_id: client || userId,
      p_month: first,
      p_annual: false
    }) : [],
    access.savings ? api.list('savings_goal_progress', {...owned, order: 'name.asc,id.asc'}) : [],
    debtRows,
    !client && ownSettings.show_bible_verses ? api.list('bible_verses', {is_active: 'eq.true', order: 'reference.asc,id.asc'}) : [],
    linkedMoves,
    client ? api.list('profiles', {id: 'eq.' + client, select: 'id,full_name'}) : [],
    !client && includeDirectory ? loadProfileDirectory(api, userId, grants, advisorActive) : new Map(),
    reportYear ? budgetLoanLinksRequest.then(rules =>
      loadAnnualReport(api, owned, access, reportYear, linkedMoves, accounts, debtRows, cashOpeningRows, rules)
    ) : null,
    access.budgets ? api.list('monthly_income_plans', {...owned, budget_month: 'eq.' + first,
      select: 'id,budget_month,amount', order: 'id.asc'}) : [],
    cashOpeningRows, accounts, periodTransfers
  ]);
  const linkedPayments = linkedPaymentAmounts(links);
  const kinds = new Map(moneyAccounts.map(row => [row.id, row.kind]));
  const summary = summarize(tx, debtMoves, linkedPayments, kinds, transfers);
  const opening = cashOpenings[0] || null;
  const accountBalances = includeBalances && !client
    ? await loadBalances(api, owned, opening, kinds) : null;
  const cash = includeCash && access.transactions && access.debts ? await loadCashReport(api, owned,
    opening, annual?.monthlyFlow || [{month, ...summary}], linkedPayments, kinds) : undefined;
  if (cash) cash.cardPayment = annual?.cardPayment ?? cardPaymentPreview(tx, debtMoves, links, debts, opening?.start_month);
  const [loanPlans, loanRates, loanHistory] = includeLoans && !client ? await Promise.all([
    api.list('loan_plans', {...owned, order: 'id.asc'}),
    api.list('loan_rate_changes', {...owned, order: 'effective_date.asc,id.asc'}),
    api.list('debt_movements', {...owned, loan_principal: 'not.is.null', order: 'movement_date.desc,id.desc'})
  ]) : [[], [], []];

  if (client) {
    const active = await api.rpc('has_advisor_access', {p_client_id: client, p_permission: 'profile'});
    const fresh = await api.list('advisor_access', {id: 'eq.' + grant.id});
    const same = fresh[0] && currentGrant(fresh[0]) &&
      Object.values(permissions).every(([flag]) => fresh[0][flag] === grant[flag]);
    if (!active || !same) return loadAccount(api, userId, '', month, includeDirectory, reportYear, includeCash, detailYear, includeBalances, includeLoans);
  }
  const incomePlanReport = compareIncomePlans(incomePlans, tx, access.transactions);
  const budgetLoanLinks = await budgetLoanLinksRequest;
  const comparison = budgetComparison(
    budgets,
    [...tx, ...budgetActualAdditions(tx, debtMoves, links, budgetLoanLinks, debts)],
    access.transactions, linkedPayments, incomePlanReport.expected
  );
  const actualByCategory = new Map(comparison.rows.map(row => [categoryKey(row.name), row]));
  const linkIds = new Set(links.filter(row => !row.managed_purchase).map(row => row.transaction_id));
  const linkedDebts = new Map();
  const linkedLoanPayments = new Map();
  for (const link of links) {
    if (!linkedDebts.has(link.transaction_id)) linkedDebts.set(link.transaction_id, []);
    if (link.debt_id) linkedDebts.get(link.transaction_id).push(link.debt_id);
    if (link.loan_principal != null) linkedLoanPayments.set(link.transaction_id, link);
  }
  const entries = tx.map(row => {
    const expense = expenseCents(row, linkedPayments);
    return {...row, occurred_on: row.transaction_date, kind: row.transaction_type,
      linked: linkIds.has(row.id), linkedDebts: linkedDebts.get(row.id), expenseAmount: expense / 100,
      loanPayment: linkedLoanPayments.get(row.id),
      spendingClass: expense && Object.hasOwn(spendingTypes, row.spending_type) ? row.spending_type : null};
  });
  const debtEntries = debtMoves.filter(row => !row.transaction_id).map(row => ({...row,
    occurred_on: row.movement_date, kind: 'debt_payment', description: row.notes || 'Pago de deuda'}));
  const transferEntries = transfers.map(row => ({...row, kind: 'transfer', occurred_on: row.transfer_date}));
  const transactions = [...entries, ...debtEntries, ...transferEntries].sort((a, b) =>
    b.occurred_on.localeCompare(a.occurred_on) || b.id.localeCompare(a.id));
  return {client, detailYear, access, grants, advisors, advisorActive, settings: ownSettings,
    profileNames, alias: profiles[0]?.full_name?.trim(), currency: client ? null : ownSettings.currency, loanPlans, loanRates, loanHistory,
    transactions, moneyAccounts, accountBalances, cashOpening: opening, spendingTypesSummary: summarizeSpendingTypes(tx, linkedPayments), categories: categories.map(row => ({...row, kind: row.transaction_type})),
    budgets: budgets.map(row => {
      const actual = actualByCategory.get(categoryKey(row.category));
      return {...row, amount: row.budget_amount, used: actual?.actual, remaining_amount: actual?.remaining, name: row.category};
    }),
    goals: goals.map(row => ({...row, target: row.target_amount, saved: row.saved_amount, due_on: row.target_date})),
    debts: debts.map(row => ({...row, principal: row.initial_balance, paid: row.total_paid, balance: row.current_balance})),
    verses, annual, cash, budgetLoanLinks, incomePlan: incomePlans[0] || null, incomePlanReport, budgetReport: comparison,
    summaries: [summary]};
}

