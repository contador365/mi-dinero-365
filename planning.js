import {dateLabel, kinds, localDate, numberLocales} from './finance.js';
import {permissions, currentGrant} from './data.js';
import {openReflections} from './reflections.js';
import {accountKinds, globalName} from './accounts.js';
import {categoryIcon, categoryIconOptions} from './category-icons.js';
import {loanTerms, loanTypes} from './loans.js';
import {loanPanel, loanSnapshot, setupLoan} from './loan-screens.js';
import {el, button, field, input, amount, select, empty, muted, heading, form, period, row, list,
  section, dialog, edit, deleteAction, editMovement, editPayment, editTransfer, editCashOpening, categoryLabel} from './screens.js';

function budgetEdit(ctx, item = {}) {
  const names = [...new Set(ctx.categories
    .filter(entry => entry.is_active && ['expense', 'saving'].includes(entry.kind))
    .map(entry => entry.name))];

  if (item.category && !names.includes(item.category)) names.unshift(item.category);

  const category = select('category', [
    ['', 'Seleccionar'],
    ...names.map(name => [name, name])
  ], item.category || '', true);
  category.disabled = Boolean(item.id);

  const target = select('budget_target', [
    ['', 'Sin vínculo'],
    ...ctx.debts.map(debt => [
      'debt:' + debt.id,
      (debt.debt_type === 'credit_card' ? 'Tarjeta · ' : 'Deuda · ') + debt.name
    ]),
    ...ctx.goals.map(goal => ['goal:' + goal.id, 'Meta de ahorro · ' + goal.name])
  ], '');

  function showCurrentTarget() {
    const key = category.value.trim().toLocaleLowerCase('es');
    const link = ctx.budgetLoanLinks.find(entry => entry.category_key === key);
    target.value = link?.debt_id ? 'debt:' + link.debt_id
      : link?.savings_goal_id ? 'goal:' + link.savings_goal_id : '';
  }

  category.addEventListener('change', showCurrentTarget);
  showCurrentTarget();

  const id = crypto.randomUUID();
  dialog(item.id ? 'Editar presupuesto' : 'Nuevo presupuesto', close => form([
    field('Categoría', category),
    field('Cantidad mensual', amount('amount', item.amount)),
    field('Vincular a una deuda o meta (opcional)', target),
    muted('Para tarjetas, cuenta la parte del pago que marques como abono a deuda anterior.')
  ], 'Guardar', async values => {
    const [type, targetId] = target.value.split(':');
    await ctx.api.rpc('save_recurring_budget_target', {
      p_id: id,
      p_month: ctx.month + '-01',
      p_category: category.value,
      p_amount: Number(values.amount),
      p_debt_id: type === 'debt' ? targetId : null,
      p_savings_goal_id: type === 'goal' ? targetId : null
    });
    close();
    ctx.message('Presupuesto guardado.');
    await ctx.load();
  }, ctx.report));
}

function incomePlanEdit(ctx) {
  const plan = ctx.incomePlan;
  edit(ctx, plan ? 'Editar ingreso estimado' : 'Agregar ingreso estimado', [
    field('Cantidad que esperas recibir', amount('amount', plan?.amount, '0'))
  ], 'monthly_income_plans', plan?.id, data => ({amount: data.amount, budget_month: ctx.month + '-01'}),
  'Ingreso estimado guardado.');
}

function budgets(ctx) {
  const incomePlan = ctx.incomePlan;
  return el('div', {class: 'flow'}, [
    el('div', {class: 'toolbar'}, [period(ctx)]),
    section('Ingreso estimado del mes', [
      incomePlan ? el('strong', {}, ctx.money(incomePlan.amount))
        : empty('Todavía no has anotado cuánto esperas recibir este mes.'),
      !ctx.client ? el('div', {class: 'actions'}, [
        button(incomePlan ? 'Editar ingreso estimado' : 'Agregar ingreso estimado', () => incomePlanEdit(ctx), {class: 'primary', 'data-guide': 'income-plan'}),
        incomePlan ? deleteAction(ctx, 'monthly_income_plans', incomePlan) : null
      ]) : null
    ]),    
    section('Presupuesto de gastos', [
      ctx.client ? null : button('Nuevo presupuesto', () => budgetEdit(ctx), {
        class: 'primary', disabled: !ctx.categories.some(c => c.kind === 'expense' && c.is_active)
      }),
      !ctx.access.transactions ? muted('Para calcular el gasto se necesita acceso a las transacciones.') : null,
      list(ctx.budgets.map(item => row(categoryLabel(item.name, 'expense', ctx.categories),
        ctx.access.transactions ? ctx.money(item.used) + ' usados de ' + ctx.money(item.amount) : 'Límite del mes',
        ctx.money(ctx.access.transactions ? item.remaining_amount : item.amount), ctx.client ? [] : [
          button('Editar', () => budgetEdit(ctx, item), {class: 'quiet'}),
          button('Dejar de repetir', () => dialog('¿Dejar de repetir este presupuesto?', close => form([
            muted('La categoría se quita a partir de este mes. Los meses anteriores conservan su presupuesto.')
          ], 'Dejar de repetir', async () => {
            await ctx.api.rpc('stop_recurring_budget', {
              p_month: ctx.month + '-01',
              p_category: item.category
            });
            close();
            ctx.message('Presupuesto actualizado.');
            await ctx.load();
          }, ctx.report)), {class: 'quiet danger'})
        ], ctx.access.transactions && Number(item.remaining_amount) < 0 ? 'danger-text' : 'positive')), 'Aún no hay presupuestos para este mes.')
    ])
  ]);
}

const goalEdit = (ctx, item = {}) => edit(ctx, item.id ? 'Editar meta' : 'Nueva meta', [
  field('Nombre', input('name', item.name, {required: true, maxlength: 100})),
  field('Cantidad que quieres ahorrar', amount('target_amount', item.target)),
  field('Ahorro inicial', amount('initial_amount', item.initial_amount ?? '0', '0')),
  field('Fecha objetivo', input('target_date', item.target_date || '', {type: 'date'}))
], 'savings_goals', item.id, data => ({...data, name: data.name.trim(), target_date: data.target_date || null}));

function chartRow(label, amountLabel, value, max, note, negative = false) {
  return el('li', {class: 'plan-chart-row' + (negative ? ' plan-chart-negative' : '')}, [
    el('div', {class: 'plan-chart-label'}, [el('strong', {}, label), el('span', {}, amountLabel)]),
    el('meter', {min: 0, max, value, 'aria-hidden': 'true'}),
    note ? muted(note) : null
  ]);
}

function planTotal(ctx, label, cents) {
  return el('p', {class: 'plan-total' + (cents < 0 ? ' plan-chart-negative' : '')},
    [label + ' ', el('strong', {}, ctx.money(cents / 100))]);
}

function goalsOverview(ctx) {
  const items = ctx.goals.filter(goal => goal.status !== 'cancelled').map(goal => ({
    ...goal, savedCents: Math.round(Number(goal.saved) * 100), targetCents: Math.round(Number(goal.target) * 100)
  }));
  if (!items.length) return null;
  const totals = items.reduce(({saved, target, remaining}, item) => ({
    saved: saved + item.savedCents, target: target + item.targetCents,
    remaining: remaining + Math.max(0, item.targetCents - item.savedCents)
  }), {saved: 0, target: 0, remaining: 0});
  return el('div', {class: 'plan-overview', role: 'region', 'aria-label': 'Panorama de metas'}, [
    planTotal(ctx, 'Total ahorrado en metas', totals.saved),
    muted('Objetivo combinado ' + ctx.money(totals.target / 100) + ' · Falta por ahorrar ' + ctx.money(totals.remaining / 100)),
    el('ul', {class: 'rows'}, items.map(item => chartRow(
      item.name, ctx.money(item.saved) + ' de ' + ctx.money(item.target),
      Math.min(item.savedCents, item.targetCents), item.targetCents,
      item.savedCents >= item.targetCents ? 'Objetivo alcanzado'
        : (item.due_on ? 'Fecha objetivo ' + dateLabel(item.due_on) : '')
    )))
  ]);
}

function goals(ctx) {
  return section('Metas de ahorro', [
    muted(ctx.client ? 'El progreso incluye los aportes visibles para tu cuenta.'
      : 'Vincula una transacción de ahorro a la meta para sumar un aporte.'),
    ctx.client ? null : button('Nueva meta', () => goalEdit(ctx), {class: 'primary', 'data-guide': 'new-goal'}),
    !ctx.client ? goalsOverview(ctx) : null,
    list(ctx.goals.map(item => {
      const progress = Math.min(100, Math.max(0, Math.floor(Number(item.progress_percentage))));
      return row([
        item.name,
        ctx.access.transactions ? el('progress', {max: 100, value: progress, 'aria-label': 'Progreso de ' + item.name}) : null
      ], (ctx.access.transactions ? ctx.money(item.saved) + ' de ' + ctx.money(item.target)
        : 'Objetivo ' + ctx.money(item.target)) + (item.due_on ? ' · ' + dateLabel(item.due_on) : ''),
      ctx.access.transactions ? progress + '%' : null, ctx.client ? [] : [
        item.status === 'active' ? button('Registrar aporte', () => editMovement(ctx, {}, {goal: item.id}), {class: 'quiet'}) : null,
        button('Editar', () => goalEdit(ctx, item), {class: 'quiet'}), deleteAction(ctx, 'savings_goals', item)
      ].filter(Boolean), 'positive');
    }), 'Aún no hay metas de ahorro.')
  ]);
}

const debtTypes = Object.entries({credit_card: 'Tarjeta de crédito', personal_loan: 'Préstamo personal',
  auto_loan: 'Préstamo de auto', mortgage: 'Hipoteca', student_loan: 'Préstamo estudiantil',
  medical: 'Deuda médica', other: 'Otra'});

function debtEdit(ctx, item = {}, hasPlan = false) {
  edit(ctx, item.id ? 'Editar deuda' : 'Nueva deuda', [
    field('Nombre', input('name', item.name, {required: true, maxlength: 100})),
    field('Tipo de deuda', select('debt_type', debtTypes, item.debt_type || 'other', true)),
    field('Balance inicial', amount('initial_balance', item.initial_balance, '0')),
    !hasPlan ? field('Tasa anual de interés (%) · opcional', input('interest_rate', Number(item.interest_rate) || '',
      {type: 'number', min: '0', max: '999.9999', step: '0.0001', inputmode: 'decimal'})) : null
  ], 'debts', item.id, data => ({
    ...data, name: data.name.trim(), ...(!hasPlan && {interest_rate: data.interest_rate || '0'})
  }));
}

const debtShare = new Intl.NumberFormat(numberLocales, {style: 'percent', maximumFractionDigits: 1});

function debtOverview(ctx, outstanding) {
  const total = outstanding.reduce((sum, debt) => sum + debt.balanceCents, 0);
  const dates = outstanding.map(debt => debt.snapshot?.projection.payoff).filter(Boolean).sort();
  return el('div', {class: 'plan-overview', role: 'region', 'aria-label': 'Panorama de deudas'}, [
    planTotal(ctx, 'Total pendiente', total),
    total && dates.length === outstanding.length ? muted('Fecha estimada para saldar todas ' + dateLabel(dates.at(-1))) : null,
    total ? el('ul', {class: 'rows'}, [...outstanding].sort((a, b) => b.balanceCents - a.balanceCents).map(debt => {
      const date = debt.snapshot?.projection.payoff;
      return chartRow(debt.name, ctx.money(debt.balance), debt.balanceCents, total,
        debtShare.format(debt.balanceCents / total) + ' del total · ' + (date
          ? 'Liquidación estimada ' + dateLabel(date)
          : debt.snapshot ? 'Liquidación sin estimado con el pago actual' : 'Sin fecha estimada'));
    })) : muted('Tus deudas registradas están saldadas.')
  ]);
}

function debtStrategies(ctx, outstanding) {
  const choice = select('debt_strategy', [['snowball', 'Bola de nieve · balance más pequeño'],
    ['avalanche', 'Avalancha · interés más alto']], 'snowball');
  const content = el('div', {'aria-live': 'polite'});
  function update() {
    const avalanche = choice.value === 'avalanche';
    const ranked = [...outstanding].filter(debt => !avalanche || debt.annualRate != null)
      .sort((a, b) => (avalanche ? b.annualRate - a.annualRate : 0) || a.balanceCents - b.balanceCents);
    content.replaceChildren(
      muted(avalanche ? 'Pon el extra en la deuda con la tasa más alta. Puede ayudarte a pagar menos intereses.'
        : 'Pon el extra en la deuda con el balance más pequeño. Cuando la saldes, pasa ese extra a la próxima.'),
      ranked.length ? el('ol', {class: 'debt-priority'}, ranked.map(debt =>
        el('li', {}, debt.name + ' · ' + ctx.money(debt.balance) + (avalanche ? ' · ' + debt.annualRate + '%' : ''))))
        : muted('Añade una tasa de interés en Editar deuda para empezar.'),
      ...(avalanche && ranked.length < outstanding.length
        ? [muted('Falta una tasa registrada para ' + outstanding.filter(debt => debt.annualRate == null).map(debt => debt.name).join(', ') + '.')] : [])
    );
  }
  choice.addEventListener('change', update);
  update();
  return el('details', {class: 'debt-strategies'}, [
    el('summary', {}, 'Cómo empezar a saldar tus deudas'),
    muted('Cubre primero los pagos requeridos de todas tus deudas. Si tienes dinero extra, escoge dónde aplicarlo.'),
    field('Estrategia para los abonos extra', choice), content,
    outstanding.some(debt => debt.snapshot) ? muted('En los préstamos con plan puedes tocar Ver ahorro para estimar cuánto ahorrarías con un abono.') : null
  ]);
}

function debts(ctx) {
  const plans = new Map(ctx.loanPlans.map(plan => [plan.id, plan]));
  const today = localDate();
  const items = ctx.debts.map(item => {
    const plan = plans.get(item.id);
    const snapshot = plan ? loanSnapshot(ctx, item, plan) : null;
    const annualRate = snapshot ? Number(loanTerms(plan, snapshot.rates, today).annualRate) : Number(item.interest_rate) || null;
    return {...item, snapshot, annualRate, balanceCents: Math.max(0, Math.round(Number(item.balance) * 100))};
  });
  const outstanding = items.filter(item => item.balanceCents > 0);
  return section('Deudas', [
    muted('Registra una compra para aumentar el balance de la deuda o un pago para reducirlo.'),
    ctx.client ? null : button('Nueva deuda', () => debtEdit(ctx), {class: 'primary', 'data-guide': 'new-debt'}),
    !ctx.client && items.length ? debtOverview(ctx, outstanding) : null,
    !ctx.client && outstanding.length ? debtStrategies(ctx, outstanding) : null,
    list(items.map(item => {
      const credit = Number(item.balance) < 0;
      const plan = item.snapshot;
      const detail = 'Balance inicial ' + ctx.money(item.principal) + ' · pagado ' + ctx.money(item.paid);
      const summary = row(item.name, detail, (credit ? 'A favor ' : 'Pendiente ') + ctx.money(Math.abs(item.balance)), ctx.client ? [] : [
        item.status === 'active' && !plan ? button('Registrar compra', () => editMovement(ctx, {}, {debt: item.id}), {class: 'quiet'}) : null,
        !plan ? button('Registrar pago', () => editPayment(ctx, {}, item.id), {class: 'quiet'}) : null,
        !plan && item.status === 'active' && loanTypes.has(item.debt_type)
          ? button('Activar plan de pagos', () => setupLoan(ctx, item), {class: 'quiet'}) : null,
        button('Editar', () => debtEdit(ctx, item, Boolean(plan)), {class: 'quiet'})
      ].filter(Boolean));
      if (plan) summary.append(loanPanel(ctx, item, plan));
      return summary;
    }), 'Aún no hay deudas registradas.')
  ]);
}

const categoryEdit = (ctx, item = {}) => edit(ctx, item.id ? 'Editar categoría' : 'Nueva categoría', [
  field('Nombre', input('name', item.name, {required: true, maxlength: 80})),
  item.id ? null : field('Tipo', select('transaction_type', Object.entries(kinds).filter(([key]) => key !== 'debt_payment'), 'expense', true)),
  field('Ícono', select('icon', categoryIconOptions(item.icon), item.icon || 'auto', true))
], 'categories', item.id, data => ({...data, name: data.name.trim()}));

function categories(ctx) {
  return section('Categorías', [
    muted('Las transacciones y los presupuestos guardan el nombre original de la categoría.'),
    button('Nueva categoría', () => categoryEdit(ctx), {class: 'primary'}),
    list(ctx.categories.map(item => row(categoryLabel(item.name, item.kind, [item]), [kinds[item.kind], item.user_id ? 'Personal' : 'Predeterminada',
      item.is_active ? null : 'Inactiva'].filter(Boolean).join(' · '), null, item.user_id ? [
      button('Editar', () => categoryEdit(ctx, item), {class: 'quiet'}), deleteAction(ctx, 'categories', item)
    ] : [])), 'Aún no hay categorías.')
  ]);
}

function accountEdit(ctx, account = {}) {
  edit(ctx, account.id ? 'Editar nombre de cuenta' : 'Nueva cuenta', [
    field('Nombre de la cuenta', input('name', account.name || '', {maxlength: 80, required: true})),
    account.id ? null : field('Tipo de cuenta', select('kind', Object.entries(accountKinds), 'checking', true))
  ], 'money_accounts', account.id, data => ({...data, name: data.name.trim()}));
}

function changeAccountArchive(ctx, account) {
  const archived = !account.archived;
  const action = archived ? 'Archivar cuenta' : 'Reactivar cuenta';
  dialog(action, close => form([
    muted(archived ? 'La cuenta dejará de aparecer al registrar transacciones nuevas. Su historial y balance se conservarán.'
      : 'Podrás volver a seleccionar esta cuenta al registrar transacciones.')
  ], action, async () => {
    await ctx.api.save('money_accounts', {archived}, account.id);
    close();
    ctx.message(archived ? 'Cuenta archivada.' : 'Cuenta reactivada.');
    await ctx.load();
  }, ctx.report));
}

function deleteAccount(ctx, account) {
  dialog('¿Eliminar cuenta?', close => form([
    muted('Se perderán el nombre y la configuración de «' + account.name + '». Esta acción es permanente. Si la cuenta tiene transacciones o transferencias, puedes archivarla para conservar su información.')
  ], 'Eliminar cuenta', async () => {
    try {
      await ctx.api.remove('money_accounts', account.id);
    } catch (error) {
      if (error.code !== '23503') throw error;
      throw new Error(account.archived
        ? 'Esta cuenta está archivada. Su historial sigue disponible en Ver transacciones.'
        : 'Esta cuenta tiene historial y no se puede eliminar. Toca Archivar cuenta para conservarlo.');
    }
    close();
    ctx.message('Cuenta eliminada.');
    await ctx.load();
  }, ctx.report));
}

function accountsOverview(ctx, active, balance) {
  if (!ctx.accountBalances) return null;
  if (ctx.cashOpening?.start_month > localDate()) {
    return muted('El balance inicial empieza el ' + dateLabel(ctx.cashOpening.start_month) + '.');
  }
  const total = ctx.moneyAccounts.reduce((sum, account) => sum + balance(account.id), balance(null));
  const savings = ctx.moneyAccounts.reduce((sum, account) => sum + (account.kind === 'savings' ? balance(account.id) : 0), 0);
  const liquid = total - savings;
  const entries = active ? [
    {name: globalName, amount: balance(null)},
    ...ctx.moneyAccounts.filter(account => !account.archived || balance(account.id) !== 0)
      .map(account => ({name: account.name, amount: balance(account.id), note: account.archived ? 'Archivada' : accountKinds[account.kind]}))
  ] : [];
  const scale = entries.reduce((max, entry) => Math.max(max, Math.abs(entry.amount)), 1);
  return el('div', {class: 'plan-overview', role: 'region', 'aria-label': 'Panorama de cuentas'}, [
    planTotal(ctx, ctx.cashOpening
      ? (active ? 'Balance total de cuentas' : 'Dinero disponible')
      : (active ? 'Cambio neto de cuentas' : 'Cambio neto del dinero disponible'), active ? total : liquid),
    active && ctx.cashOpening ? muted('Dinero disponible ' + ctx.money(liquid / 100) + ' · Ahorros en cuentas ' + ctx.money(savings / 100)) : null,
    !ctx.cashOpening ? muted('Configura el balance inicial para ver cuánto dinero tienes disponible.') : null,
    active ? el('ul', {class: 'rows'}, entries.map(({name, amount, note}) =>
      chartRow(name, ctx.money(amount / 100), Math.abs(amount), scale, note, amount < 0))) : null
  ]);
}

function accounts(ctx) {
  const active = ctx.settings.detailed_accounts;
  const toggle = button(active ? 'Usar modo sencillo' : 'Activar cuentas detalladas', async event => {
    const control = event.currentTarget;
    control.disabled = true;
    try {
      await ctx.api.updateSettings(ctx.user.id, {detailed_accounts: !active});
      await ctx.load();
    } catch (error) {
      ctx.report(error);
    } finally {
      control.disabled = false;
    }
  }, {class: 'primary'});
  const balance = account => ctx.accountBalances?.get(account) ?? 0;
  const balanceStarted = !ctx.cashOpening || ctx.cashOpening.start_month <= localDate();
  const shownBalance = account => balanceStarted ? ctx.money(balance(account) / 100) : null;
  const current = ctx.moneyAccounts.filter(account => !account.archived);
  const archived = ctx.moneyAccounts.filter(account => account.archived);
  function accountRow(account) {
    return row(account.name, accountKinds[account.kind] + (account.archived ? ' · Archivada' : ''), shownBalance(account.id), [
      button('Ver transacciones', () => ctx.openAccount(account.id), {class: 'quiet'}),
      !account.archived ? button('Editar nombre', () => accountEdit(ctx, account), {class: 'quiet'}) : null,
      !account.archived && ctx.cashOpening ? button('Asignar balance inicial', () => editTransfer(ctx, {}, account), {class: 'quiet'}) : null,
      button(account.archived ? 'Reactivar cuenta' : 'Archivar cuenta', () => changeAccountArchive(ctx, account), {class: 'quiet'}),
      button('Eliminar cuenta', () => deleteAccount(ctx, account), {class: 'quiet danger'})
    ]);
  }
  return section('Cuentas detalladas', [
    muted(active ? 'Primero configura el balance inicial global. Luego crea tus cuentas y usa Asignar balance inicial para repartir entre ellas el dinero que ya anotaste.'
      : 'En el modo sencillo, registra tus transacciones con un solo balance de dinero disponible. Activa esta función cuando quieras llevar cuentas separadas.'),
    el('div', {class: 'actions'}, [
      toggle,
      button(ctx.cashOpening ? 'Editar balance inicial' : 'Configurar balance inicial',
        () => editCashOpening(ctx), {class: 'quiet'}),
      active ? button('Guía de cuentas', ctx.openGuide, {class: 'quiet'}) : null
    ]),
    accountsOverview(ctx, active, balance),
    active ? el('div', {class: 'actions', 'data-guide': 'account-setup'}, [
      button('Nueva cuenta', () => accountEdit(ctx), {class: 'quiet'}),
      current.length ? button('Transferir', () => editTransfer(ctx), {class: 'quiet'}) : null
    ]) : null,
    active ? el('ul', {class: 'rows'}, [
      row(globalName, ctx.cashOpening ? (balanceStarted ? 'Balance al día de hoy' : 'Balance inicial programado')
        : 'Cambio neto · Balance inicial pendiente', shownBalance(null),
        [button('Ver transacciones', () => ctx.openAccount('global'), {class: 'quiet'})]),
      ...current.map(accountRow)
    ]) : null,
    active && archived.length ? el('div', {}, [
      el('h3', {}, 'Cuentas archivadas'),
      el('ul', {class: 'rows'}, archived.map(accountRow))
    ]) : null,
    active ? muted('La cuenta de ahorros dice dónde está el dinero. La meta dice para qué lo guardas.') : null,
    active && ctx.debts.length ? muted('Puedes filtrar tus tarjetas y préstamos desde Transacciones. Sus balances están en Deudas.') : null
  ]);
}

const plans = [
  ['accounts', 'Cuentas', accounts], ['categories', 'Categorías', categories],
  ['debts', 'Deudas', debts], ['savings', 'Metas', goals], ['budgets', 'Presupuestos', budgets]
];

export function planning(ctx) {
  const available = plans.filter(([key]) => ctx.client ? ctx.access[key] : true);
  const active = available.find(([key]) => key === ctx.plan) || available[0];
  return el('div', {class: 'flow'}, [
    heading('Tu plan', 'Organiza cómo quieres usar tu dinero.'),
    active ? el('nav', {class: 'subnav', 'aria-label': 'Tu plan'}, available.map(([key, label]) => button(label, () => ctx.setPlan(key), {
      'aria-current': active[0] === key ? 'page' : null
    }))) : null,
    active ? active[2](ctx) : empty('Esta autorización se gestiona desde la cuenta del titular.')
  ]);
}

function reflectionCarousel(ctx) {
  const {readings, remember} = openReflections(ctx.verses, ctx.user.id);
  if (!readings.length) return empty('Aún no hay reflexiones disponibles.');
  let index = 0;
  const article = el('article', {class: 'reflection-card', 'aria-labelledby': 'reflection-reference'});
  const position = el('span', {class: 'reflection-position', role: 'status'});
  function showReading() {
    const reading = readings[index];
    remember(reading);
    article.replaceChildren(
      el('h2', {id: 'reflection-reference'}, reading.reference),
      el('blockquote', {}, reading.verse_text),
      ...(reading.translation ? [el('p', {class: 'reflection-translation'}, reading.translation)] : []),
      el('div', {class: 'reflection-note'}, [
        el('h3', {}, 'Para reflexionar'),
        el('p', {}, reading.reflection)
      ])
    );
    position.textContent = (index + 1) + ' de ' + readings.length;
  }
  function move(offset) {
    index = (index + offset + readings.length) % readings.length;
    showReading();
  }
  showReading();
  return el('div', {class: 'reflection-carousel'}, [
    article,
    readings.length > 1 ? el('div', {class: 'reflection-controls', role: 'group', 'aria-label': 'Navegar reflexiones'}, [
      button('Anterior', () => move(-1), {class: 'quiet', 'aria-controls': 'reflection-reference'}),
      position,
      button('Siguiente', () => move(1), {class: 'primary', 'aria-controls': 'reflection-reference'})
    ]) : null
  ]);
}

export function journal(ctx) {
  if (ctx.client) return empty('Abre tu cuenta para ver las reflexiones.');
  const show = ctx.settings.show_bible_verses;
  const toggle = button(show ? 'Ocultar versículos' : 'Mostrar versículos', async event => {
    const target = event.currentTarget;
    target.disabled = true;
    try {
      await ctx.api.updateSettings(ctx.user.id, {show_bible_verses: !show});
      await ctx.load();
    } catch (error) {
      ctx.report(error);
    } finally {
      target.disabled = false;
    }
  }, {class: 'quiet'});
  return el('div', {class: 'flow'}, [
    heading('Reflexiones', null, toggle),
    show ? reflectionCarousel(ctx) : empty('Los versículos están ocultos en tu cuenta.')
  ]);
}

function grantAccess(ctx) {
  const choices = ctx.advisors.filter(advisor => advisor.is_active && advisor.user_id !== ctx.user.id);
  dialog('Autorizar a un CPA', close => form([
    field('Asesor', select('advisor_id', [['', 'Seleccionar'], ...choices.map(a => [a.user_id, a.professional_name])], '', true)),
    ...Object.values(permissions).map(([flag, label]) => field(label, input(flag, 'yes', {
      type: 'checkbox', checked: flag !== 'can_view_receipts'
    }))),
    field('Fecha de vencimiento (opcional)', input('expires', '', {type: 'date'}))
  ], 'Dar acceso de lectura', async data => {
    const flags = Object.fromEntries(Object.values(permissions).map(([flag]) => [flag, data[flag] === 'yes']));
    if (!Object.values(flags).some(Boolean)) throw new Error('Selecciona al menos un permiso.');
    if (flags.can_view_receipts && !flags.can_view_transactions) {
      throw new Error('Selecciona también Transacciones para que el CPA pueda abrir los recibos desde la app.');
    }
    const expiry = data.expires ? new Date(data.expires + 'T23:59:59') : null;
    if (expiry && expiry.getTime() <= Date.now()) throw new Error('Selecciona una fecha de vencimiento futura.');
    try {
      await ctx.api.save('advisor_access', {advisor_id: data.advisor_id, ...flags, expires_at: expiry?.toISOString() || null});
    } catch (error) {
      if (error.code === '23505') throw new Error('Ya hay un permiso para este asesor. Revisa tus autorizaciones.');
      throw error;
    }
    close();
    ctx.message('Acceso autorizado.');
    await ctx.load();
  }, ctx.report));
}

function revokeAccess(ctx, grant) {
  dialog('¿Revocar este acceso?', close => form([
    muted('El asesor perderá acceso a futuras consultas.')
  ], 'Revocar acceso', async () => {
    const changed = await ctx.api.rpc('revoke_advisor_access', {p_access_id: grant.id});
    close();
    ctx.message(changed ? 'Acceso revocado.' : 'Este acceso ya no está disponible.');
    await ctx.load();
  }, ctx.report));
}

function editProfileName(ctx, name) {
  dialog('Nombre para tu asesor', close => form([
    muted('Los asesores activos que autorices podrán ver este nombre.'),
    field('Nombre del titular', input('full_name', name, {
      autocomplete: 'name', maxlength: 100, required: true
    }))
  ], 'Guardar nombre', async ({full_name}) => {
    const trimmed = full_name.trim();
    if (!trimmed) throw new Error('Escribe el nombre que quieres mostrar.');
    await ctx.api.save('profiles', {full_name: trimmed}, ctx.user.id);
    close();
    ctx.message('Nombre guardado.');
    await ctx.load();
  }, ctx.report));
}

export function sharing(ctx) {
  if (ctx.client) return empty('Vuelve a tu cuenta para gestionar tus autorizaciones.');
  const outgoing = ctx.grants.filter(grant => grant.client_id === ctx.user.id);
  const incoming = ctx.grants.filter(grant => grant.advisor_id === ctx.user.id);
  const myName = ctx.profileNames.get(ctx.user.id) || '';
  const hasAdvisors = ctx.advisors.some(advisor => advisor.is_active && advisor.user_id !== ctx.user.id);
  const advisorNames = new Map(ctx.advisors.map(advisor => [advisor.user_id, advisor]));
  const details = grant => [
    grant.revoked_at ? 'Revocado' : currentGrant(grant) ? 'Vigente' : 'Vencido',
    ...Object.values(permissions).filter(([flag]) => grant[flag]).map(([, label]) => label)
  ].join(' · ');
  return el('div', {class: 'flow'}, [
    heading('Acceso CPA', 'Administra quién puede consultar tu información.',
      button('Autorizar CPA', () => grantAccess(ctx), {class: 'primary', disabled: !hasAdvisors, 'data-guide': 'advisor'})),
    section('Consultas y ayuda', [
      muted('Hazle una pregunta a tu CPA o pide ayuda con la app. Las respuestas llegan a la campanita.'),
      button('Ver consultas CPA', () => ctx.openInbox(), {class: 'quiet'})
    ]),
    hasAdvisors ? null : empty('Aún no hay otro asesor activo en el directorio.'),
    section('Mi nombre para el CPA', [
      myName ? el('strong', {}, myName) : muted('Agrega tu nombre para que el asesor pueda reconocer tu cuenta.'),
      button(myName ? 'Editar mi nombre' : 'Agregar mi nombre', () => editProfileName(ctx, myName), {class: 'quiet'})
    ]),
    section('Accesos que otorgaste', [list(outgoing.map(grant => row(advisorNames.get(grant.advisor_id)?.professional_name || 'Asesor',
      details(grant), null, grant.revoked_at ? [] : [
        button('Revocar', () => revokeAccess(ctx, grant), {class: 'quiet danger'})
      ])), 'Aún no has autorizado a un CPA.')]),
    ctx.advisorActive ? section('Cuentas que puedes consultar', [list(incoming.map(grant => row(
      currentGrant(grant) ? ctx.profileNames.get(grant.client_id) || 'Titular sin nombre' : 'Cuenta compartida',
      details(grant), null, currentGrant(grant) ? [
        button('Ver cuenta', () => ctx.setClient(grant.client_id), {class: 'quiet'})
      ] : [])), 'Aún no tienes cuentas compartidas.')]) : null
  ]);
}

