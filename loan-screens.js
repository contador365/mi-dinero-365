import {accountChoices} from './accounts.js';
import {cents, dateLabel, localDate, moneyFormatter} from './finance.js';
import {loanAmounts, loanInstallment, loanParts, loanProjection, loanTerms, loanTotal} from './loans.js';
import {amount, button, deleteAction, dialog, el, field, form, input, muted, select} from './screens.js';

const money = (ctx, value) => ctx.money(value / 100);
const decimal = value => (value / 100).toFixed(2);
const dateInput = (name, value, bounds = {}) => input(name, value, {type: 'date', required: true, ...bounds});
const rateInput = value => input('annual_rate', value, {type: 'number', min: '0', max: '100', step: '0.0001', required: true});
const zeroFees = {insurance: 0, property_tax: 0, other_fees: 0};
const estimateProject = (balance, plan, rates, history, extra) => loanProjection(
  plan, rates, history.filter(item => item.loan_due_date).map(item => item.loan_due_date), balance, extra);

export function setupLoan(ctx, debt) {
  const today = localDate();
  dialog('Activar plan de pagos', close => form([
    muted('Usa el principal pendiente de tu estado de cuenta. Si lo corriges aquí, se registra un ajuste de balance sin crear un pago.'),
    field('Balance de principal actual', amount('balance', debt.balance)),
    field('Fecha del balance actual', dateInput('balance_date', today, {max: today})),
    field('Tasa de interés anual (%)', rateInput(debt.interest_rate ?? 0)),
    field('Meses que faltan', input('remaining_months', '', {type: 'number', min: 1, max: 600, step: 1, required: true})),
    field('Fecha del próximo pago', dateInput('first_due', '')),
    field('Pago mensual total', amount('monthly_payment', Number(debt.minimum_payment) || '')),
    ...loanParts.slice(2).map(([key, label]) => field(label + ' incluidos en el pago', amount(key, '0.00', '0')))
  ], 'Activar plan', async values => {
    if (values.first_due < values.balance_date) throw new Error('El primer pago debe ser en la fecha del balance o después.');
    const fees = Object.keys(zeroFees).reduce((total, key) => total + cents(values[key]), 0);
    if (fees >= cents(values.monthly_payment)) throw new Error('El pago debe dejar una cantidad para principal e interés.');
    await ctx.api.rpc('md365_activate_loan_plan', {p_debt: debt.id, p_expected_balance: debt.balance,
      ...Object.fromEntries(Object.entries(values).map(([key, value]) => ['p_' + key, key === 'remaining_months' ? Number(value) : value]))});
    close();
    ctx.message('Plan de pagos activado.');
    await ctx.load();
  }, ctx.report));
}

function rateChange(ctx, debt, plan, rates, history, projection) {
  const date = dateInput('effective_date', projection.installments[0]?.due || localDate(), {min: plan.balance_date});
  const rate = rateInput(loanTerms(plan, rates, date.value).annualRate);
  const payment = amount('monthly_payment', rates.find(row => row.effective_date === date.value)?.monthly_payment ?? '', '0.01');
  payment.required = false;
  const preview = el('div', {'aria-live': 'polite'});
  const candidate = () => ({effective_date: date.value, annual_rate: rate.value, monthly_payment: payment.value || null});
  const withChange = change => [...rates.filter(row => row.effective_date !== change.effective_date), change]
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date));
  function update() {
    if (!date.value || !rate.validity.valid || !payment.validity.valid) return;
    const updated = estimateProject(debt.balance, plan, withChange(candidate()), history);
    const first = updated.installments[0];
    preview.replaceChildren(muted(updated.shortfall ? 'El pago proyectado queda por debajo del interés y los cargos en algún mes.'
      : (first ? 'Próximo pago estimado ' + money(ctx, loanTotal(first.parts)) + ' · ' : '')
        + (updated.payoff ? 'Último pago estimado ' + dateLabel(updated.payoff) + ' · Interés estimado ' + money(ctx, updated.interest)
          : 'El plan no llega a $0.00 dentro de la proyección.')));
  }
  date.addEventListener('change', () => {
    const saved = rates.find(row => row.effective_date === date.value);
    rate.value = loanTerms(plan, rates, date.value).annualRate;
    payment.value = saved?.monthly_payment ?? '';
    update();
  });
  rate.addEventListener('input', update);
  payment.addEventListener('input', update);
  update();
  dialog('Cambiar tasa de interés', close => form([
    field('Fecha de vigencia', date), field('Nueva tasa anual (%)', rate),
    field('Nuevo pago mensual total (opcional)', payment),
    muted('Si dejas el pago en blanco, se conserva el pago vigente. La tasa se aplica a las cuotas desde esa fecha.'),
    preview
  ], 'Guardar tasa', async () => {
    const change = candidate();
    const fees = plan.insurance * 100 + plan.property_tax * 100 + plan.other_fees * 100;
    if (change.monthly_payment && cents(change.monthly_payment) <= Math.round(fees)) {
      throw new Error('El pago debe dejar una cantidad para principal e interés.');
    }
    const existing = rates.find(row => row.effective_date === change.effective_date);
    const {effective_date, ...updates} = change;
    if (existing) await ctx.api.save('loan_rate_changes', updates, existing.id);
    else await ctx.api.save('loan_rate_changes', {...change, debt_id: debt.id}, undefined, crypto.randomUUID());
    close();
    ctx.message('Tasa guardada. Actualizamos la proyección.');
    await ctx.load();
  }, ctx.report));
}

function compareExtra(ctx, debt, plan, rates, history, baseline) {
  const extra = amount('extra', '100.00');
  const frequency = select('frequency', [['once', 'Una vez'], ['monthly', 'Cada mes']], 'once');
  const result = el('div', {'aria-live': 'polite'});
  function compare() {
    if (!extra.validity.valid || !extra.value) {
      result.replaceChildren();
      return;
    }
    const added = cents(extra.value);
    const next = estimateProject(debt.balance, plan, rates, history, {[frequency.value]: added});
    if (next.balance) {
      result.replaceChildren(muted('Con este abono, el préstamo no llega a $0.00 dentro de la proyección.'));
      return;
    }
    const monthIndex = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
    const monthsSaved = baseline.payoff ? Math.max(0, monthIndex(baseline.payoff) - monthIndex(next.payoff || localDate())) : 0;
    result.replaceChildren(el('p', {}, ['Liquidación estimada ', el('strong', {}, dateLabel(next.payoff) || 'hoy')]),
      baseline.balance ? muted('El plan actual no tiene fecha de liquidación estimada para calcular la diferencia.')
        : el('p', {}, 'Ahorro estimado en intereses ' + money(ctx, baseline.interest - next.interest)
          + ' · Meses que adelantarías la liquidación ' + monthsSaved
          + ' · Pagos mensuales que evitarías ' + (baseline.installments.length - next.installments.length)));
  }
  extra.addEventListener('input', compare);
  frequency.addEventListener('change', compare);
  compare();
  dialog('Ver ahorro con un abono extra', () => el('div', {class: 'form'}, [
    field('Abono adicional al principal', extra), field('Frecuencia', frequency),
    result, muted('Puedes probar distintas cantidades. La simulación usa la tasa registrada y los cambios que ya ingresaste.')
  ]));
}

async function registerLoanPayment(ctx, debt, plan, due = null, parts = null, useExisting = false) {
  const today = localDate();
  let expenses = [];
  if (useExisting) {
    expenses = await ctx.api.list('transactions', {user_id: 'eq.' + ctx.user.id, transaction_type: 'eq.expense',
      charged_to_debt_id: 'is.null', transaction_date: 'gte.' + plan.balance_date,
      select: 'id,transaction_date,amount,description,category', order: 'transaction_date.desc,id.desc'});
    if (!ctx.isCurrentView()) return;
  }
  const id = crypto.randomUUID();
  const paidDate = dateInput('paid_date', due && due < today ? due : today, {min: plan.balance_date, max: today});
  const sources = select('transaction', [['', 'Seleccionar el gasto'], ...expenses.map(item => [item.id,
    dateLabel(item.transaction_date) + ' · ' + (item.description || item.category) + ' · ' + ctx.money(item.amount)])], '', true);
  sources.addEventListener('change', () => {
    const selected = expenses.find(item => item.id === sources.value);
    if (selected) paidDate.value = selected.transaction_date;
  });
  const fields = (due ? loanParts : loanParts.slice(0, 1)).map(([key, label]) =>
    [key, label, amount(key, parts ? decimal(parts[key]) : '', due ? '0' : '0.01')]);
  const total = el('strong', {'aria-live': 'polite'});
  function update() {
    total.textContent = fields.every(([, , control]) => control.validity.valid)
      ? 'Total del pago ' + money(ctx, loanTotal(loanAmounts(Object.fromEntries(fields.map(([key, , control]) => [key, control.value]))))) : '';
  }
  fields.forEach(([, , control]) => control.addEventListener('input', update));
  update();
  dialog(due ? 'Confirmar pago de préstamo' : 'Abono extra al principal', close => form([
    due ? muted('Cuota del ' + dateLabel(due) + '. Ajusta el desglose para que coincida con tu estado de cuenta.') : null,
    useExisting ? field('Transacción ya registrada', sources) : null,
    field('Fecha del pago', paidDate),
    !useExisting && ctx.settings.detailed_accounts ? field('Cuenta de donde salió el dinero', select('account', accountChoices(ctx), '')) : null,
    ...fields.map(([, label, control]) => field(label, control)), total,
    muted('Principal pendiente ' + ctx.money(debt.balance))
  ], useExisting ? 'Vincular y confirmar' : 'Confirmar pago', async values => {
    const amounts = loanAmounts(values);
    const sum = loanTotal(amounts);
    if (!sum || amounts.principal > Math.round(Number(debt.balance) * 100)) {
      throw new Error('Entra una cantidad de pago válida y un principal que no exceda el balance pendiente.');
    }
    if (useExisting) {
      const selected = expenses.find(item => item.id === values.transaction);
      if (!selected || Math.round(Number(selected.amount) * 100) !== sum || selected.transaction_date !== values.paid_date) {
        throw new Error('La fecha y el total deben coincidir con la transacción seleccionada.');
      }
    }
    await ctx.api.rpc('md365_confirm_loan_payment', {
      p_id: id, p_debt: debt.id, p_date: values.paid_date, p_due: due, p_expected_balance: debt.balance,
      p_account: values.account || null, p_transaction: values.transaction || null,
      ...Object.fromEntries(Object.entries(amounts).map(([key, value]) => ['p_' + key, decimal(value)]))
    });
    close();
    ctx.message(due ? 'Pago confirmado.' : 'Abono aplicado al principal.');
    await ctx.load();
  }, ctx.report));
}

export function loanSnapshot(ctx, debt, plan) {
  const rates = ctx.loanRates.filter(change => change.debt_id === debt.id);
  const history = ctx.loanHistory.filter(item => item.debt_id === debt.id);
  return {plan, rates, history, projection: estimateProject(debt.balance, plan, rates, history)};
}

function amortizationTable(ctx, installments) {
  const format = moneyFormatter(null);
  const columns = ['Fecha', 'Pago', 'Principal', 'Interés', 'Balance'];
  const tbody = el('tbody');
  const table = el('table', {class: 'report-table amortization-table', 'aria-label': 'Tabla de amortización'}, [
    el('thead', {}, el('tr', {}, columns.map(label => el('th', {scope: 'col'}, label)))),
    tbody
  ]);
  function appendRows(start, end) {
    tbody.append(...installments.slice(start, end).map(({due, parts, end: balance}) =>
      el('tr', {}, [
        el('th', {scope: 'row'}, dateLabel(due)),
        ...[loanTotal(parts), parts.principal, parts.interest, balance].map(value => el('td', {}, format(value / 100)))
      ])));
  }
  appendRows(0, 12);
  return el('details', {}, [
    el('summary', {}, 'Pagos futuros estimados'),
    muted('El pago incluye seguros, contribuciones y otros cargos si aplican. El balance es el principal pendiente después de cada pago.'
      + (ctx.currency ? ' Cantidades en ' + ctx.currency + '.' : '')),
    el('div', {class: 'report-table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Pagos estimados por fecha'}, table),
    installments.length > 12 ? button('Ver los ' + installments.length + ' pagos estimados', event => {
      appendRows(12);
      event.currentTarget.hidden = true;
      table.closest('[role="region"]').focus({preventScroll: true});
    }, {class: 'quiet'}) : null
  ]);
}

export function loanPanel(ctx, debt, {plan, rates, history, projection}) {
  const next = projection.installments[0];
  const nextDate = projection.nextDue;
  const parts = next?.parts ?? (nextDate ? loanInstallment(plan, rates, nextDate, projection.startingBalance) : null);
  const terms = nextDate ? loanTerms(plan, rates, nextDate) : null;
  const openPayment = (due, breakdown, linked) => {
    void registerLoanPayment(ctx, debt, plan, due, breakdown, linked).catch(ctx.report);
  };
  return el('section', {class: 'loan-plan', 'aria-label': 'Plan de pagos de ' + debt.name}, [
    el('h3', {}, 'Plan de pagos'),
    nextDate ? el('p', {}, ['Próximo pago pendiente ', el('strong', {}, dateLabel(nextDate) + ' · ' + money(ctx, loanTotal(parts)))]) : null,
    terms ? muted('Tasa anual para el próximo pago ' + Number(terms.annualRate) + '% · Pago mensual acordado ' + money(ctx, terms.payment)) : null,
    projection.startingBalance === 0 ? el('p', {}, 'Deuda saldada · ' + ctx.money(0))
      : muted(projection.payoff ? 'Último pago estimado ' + dateLabel(projection.payoff) + ' · Interés pendiente estimado '
        + money(ctx, projection.interest) : 'La proyección todavía no llega a $0.00.'),
    projection.termBalance ? muted('Principal proyectado al terminar el plazo indicado ' + money(ctx, projection.termBalance)) : null,
    projection.shortfall ? muted('El pago previsto queda por debajo del interés y los cargos en algún mes. Verifica las cantidades.') : null,
    el('div', {class: 'actions'}, [
      nextDate ? button('Confirmar pago', () => openPayment(nextDate, parts, false), {class: 'primary'}) : null,
      nextDate ? button('Vincular transacción', () => openPayment(nextDate, parts, true), {class: 'quiet'}) : null,
      projection.startingBalance ? button('Abono extra al principal', () => openPayment(null, null, false), {class: 'quiet'}) : null,
      projection.startingBalance ? button('Ver ahorro', () => compareExtra(ctx, debt, plan, rates, history, projection), {class: 'quiet'}) : null,
      projection.startingBalance ? button('Cambiar tasa de interés', () => rateChange(ctx, debt, plan, rates, history, projection), {class: 'quiet'}) : null
    ]),
    projection.installments.length ? amortizationTable(ctx, projection.installments) : null,
    rates.length ? el('details', {}, [
      el('summary', {}, 'Cambios de tasa registrados'),
      el('ul', {class: 'rows'}, rates.map(change => el('li', {}, dateLabel(change.effective_date) + ' · '
        + Number(change.annual_rate) + '%' + (change.monthly_payment == null ? '' : ' · Pago ' + ctx.money(change.monthly_payment)))))
    ]) : null,
    history.length ? el('details', {}, [
      el('summary', {}, 'Pagos confirmados'),
      el('ul', {class: 'rows'}, history.map(item => el('li', {}, [
        el('strong', {}, dateLabel(item.movement_date) + ' · ' + (item.loan_due_date ? 'Pago' : 'Abono extra') + ' · ' + ctx.money(item.amount)),
        muted(loanParts.map(([key, label]) => label + ' ' + ctx.money(item['loan_' + key])).join(' · ')),
        deleteAction(ctx, 'debt_movements', item)
      ])))
    ]) : null
  ]);
}
