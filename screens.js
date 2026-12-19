import {cents, kinds, spendingTypes, localDate, dateLabel, numberLocales} from './finance.js';
import {summarizeSpendingTypes, transactionPayload} from './data.js';
import {accountChoices, accountLabel, accountName, filterByAccount, globalName} from './accounts.js';
import {categoryIcon} from './category-icons.js';
import {loanParts} from './loans.js';

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value != null && value !== false) node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) if (child != null && child !== false) node.append(child);
  return node;
}

export function button(text, action, attrs = {}) {
  const node = el('button', {type: 'button', ...attrs}, text);
  node.addEventListener('click', action);
  return node;
}

const field = (label, input) => el('label', {class: 'field'}, [el('span', {}, label), input]);
const input = (name, value = '', attrs = {}) => el('input', {name, value, ...attrs});
const amount = (name, value, minimum = '0.01') => input(name, value, {
  type: 'number', min: minimum, max: '9999999999.99', step: '0.01', inputmode: 'decimal', placeholder: '0.00', required: true
});
const option = (value, label, selected) => el('option', {value, selected: value === selected}, label);
const select = (name, items, selected, required = false) =>
  el('select', {name, required}, items.map(([value, label]) => option(value, label, selected)));
const empty = text => el('p', {class: 'empty'}, text);
const muted = text => el('p', {class: 'muted'}, text);
const heading = (name, text, action) => el('header', {class: 'page-heading'}, [
  el('div', {}, [el('h1', {}, name), text && muted(text)]), action
]);

function form(fields, label, submit, report) {
  const action = el('button', {type: 'submit', class: 'primary'}, label);
  const problem = el('p', {class: 'form-problem', role: 'alert', hidden: true});
  const form = el('form', {class: 'form'}, [...fields, problem, action]);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (action.disabled) return;
    const data = Object.fromEntries(new FormData(form));
    problem.hidden = true;
    action.disabled = true;
    try {
      await submit(data);
    } catch (error) {
      problem.textContent = /fetch|network|load failed/i.test(error.message) ? 'Comprueba tu conexión y vuelve a intentar.' : error.message;
      problem.hidden = false;
      report(error);
    } finally {
      action.disabled = false;
    }
  });
  return form;
}

export function authScreen({email, codeSent, send, verify, change, report, install, passkey, usedPasskey}) {
  const authForm = codeSent
    ? form([field('Código de verificación', input('token', '', {
      id: 'otp-code', inputmode: 'numeric', autocomplete: 'one-time-code',
      pattern: '[0-9]{6,10}', maxlength: 10, required: true
    }))], 'Entrar', ({token}) => verify(token), report)
    : form([field('Correo electrónico', input('email', email, {
      id: 'email', type: 'email', autocomplete: 'email', placeholder: 'tu@correo.com', required: true
    }))], 'Enviarme un código', ({email: address}) => send(address.trim()), report);
  const passkeyButton = !codeSent && passkey ? button(
    usedPasskey ? 'Entrar con llave de acceso' : 'Ya tengo una llave de acceso', async event => {
      if (authForm.querySelector('[type="submit"]').disabled) return;
      const target = event.currentTarget;
      target.disabled = true;
      authForm.inert = true;
      try { await passkey(); }
      catch (error) { report(error); }
      finally { authForm.inert = false; target.disabled = false; }
    }, {class: usedPasskey ? 'primary' : 'quiet'}) : null;
  return el('div', {class: 'welcome'}, [
    el('section', {class: 'welcome-hero'}, [
      el('div', {class: 'rings', 'aria-hidden': 'true'}, [el('i'), el('i'), el('i')]),
      el('img', {src: './icons/icon-192.png', width: '68', height: '68', alt: ''}),
      el('h1', {}, ['Administra con ', el('em', {}, 'propósito.')]),
      el('p', {}, 'Tus ingresos, gastos y metas, en un solo lugar.'),
      el('ul', {class: 'hero-list'}, ['Organiza tus transacciones', 'Planifica tus próximos pasos', 'Reflexiona sobre tus decisiones'].map(
        label => el('li', {}, [el('span', {'aria-hidden': 'true'}, '✓'), label])))
    ]),
    el('section', {class: 'welcome-auth'}, [
      el('h2', {}, codeSent ? 'Verifica tu correo' : 'Entra a tu cuenta'),
      usedPasskey ? passkeyButton : null,
      muted(codeSent ? 'Enviamos un código a ' + email + '.'
        : usedPasskey ? 'También puedes entrar con un código por correo.'
          : passkey ? 'Entra con tu correo y el código que te enviemos. Después podrás activar una llave de acceso.'
            : 'Entra con tu correo y el código que te enviemos.'),
      authForm,
      !usedPasskey ? passkeyButton : null,
      codeSent ? el('div', {class: 'actions'}, [
        button('Cambiar correo', change, {class: 'quiet'}),
        button('Reenviar código', async event => {
          const target = event.currentTarget;
          target.disabled = true;
          try { await send(email); } catch (error) { report(error); } finally { target.disabled = false; }
        }, {class: 'quiet'})
      ]) : null,
      install ? button('Instalar en este dispositivo', install, {class: 'quiet'}) :
        muted('En iPhone puedes instalarla desde Compartir → Agregar a inicio.')
    ])
  ]);
}

function period(ctx) {
  const month = input('month', ctx.month, {type: 'month', required: true});
  month.addEventListener('change', () => ctx.setMonth(month.value));
  return field('Mes', month);
}

function row(title, detail, value, actions = [], className = '') {
  return el('li', {class: 'row'}, [
    el('div', {class: 'row-description'}, [el('strong', {}, title), detail ? el('small', {}, detail) : null]),
    value != null ? el('span', {class: 'row-value ' + className}, value) : null,
    actions.length ? el('div', {class: 'actions row-actions'}, actions) : null
  ]);
}
const list = (items, blank) => items.length ? el('ul', {class: 'rows'}, items) : empty(blank);
const section = (title, children) => el('section', {class: 'panel'}, [el('h2', {}, title), ...children]);

function metric(ctx, label, value, className = '', detail = '') {
  return el('div', {class: 'metric ' + className}, [el('span', {}, label), el('strong', {}, ctx.money(value)),
    detail ? el('p', {class: 'metric-note'}, detail) : null]);
}

const spendingIcons = {need: '✓', want: '★', impulse: '!'};
const spendingShare = new Intl.NumberFormat(numberLocales, {style: 'percent', maximumFractionDigits: 1});

function spendingBadge(type) {
  return el('span', {class: 'spending-badge spending-' + type}, [
    el('span', {class: 'spending-icon', 'aria-hidden': 'true'}, spendingIcons[type]),
    el('span', {}, spendingTypes[type])
  ]);
}

function spendingOverview(ctx, totals = ctx.spendingTypesSummary) {
  const panel = section(ctx.movementYear ? 'Gastos del año por clasificación' : 'Gastos del mes por clasificación', [
    el('div', {class: 'spending-overview'}, totals.map(item =>
      el('article', {class: 'spending-tile spending-' + item.key}, [
        spendingBadge(item.key),
        el('strong', {class: 'spending-amount'}, ctx.money(item.amount)),
        el('span', {class: 'spending-percent'}, spendingShare.format(item.share) + ' del total')
      ])))
  ]);
  panel.dataset.guide = 'spending';
  return panel;
}

function categoryLabel(name, kind, categories) {
  return el('span', {class: 'category-label'}, [
    el('span', {class: 'category-icon', 'aria-hidden': 'true'}, categoryIcon(name, kind, categories)),
    el('span', {}, name)
  ]);
}

function movementRow(ctx, item, actions = [], displayedAmount = item.amount) {
  if (item.kind === 'transfer') {
    const direction = 'De ' + accountName(ctx.moneyAccounts, item.source_account_id) +
      ' a ' + accountName(ctx.moneyAccounts, item.destination_account_id);
    return row(item.description || 'Transferencia', dateLabel(item.occurred_on) + ' · ' + direction, ctx.money(item.amount), actions);
  }
  const debt = ctx.debts.find(d => d.id === item.debt_id)?.name;
  const chargedDebt = item.charged_to_debt_id && ctx.debts.find(d => d.id === item.charged_to_debt_id)?.name;
  const chargeLabel = item.charged_to_debt_id ? (chargedDebt ? 'Cargado a ' + chargedDebt : 'Compra a crédito') : null;
  const accountLabel = !item.charged_to_debt_id && (ctx.settings.detailed_accounts || item.account_id)
    ? accountName(ctx.moneyAccounts, item.account_id) : null;
  const parts = [dateLabel(item.occurred_on),
    item.category ? categoryLabel(item.category, item.kind, ctx.categories) : debt || kinds[item.kind],
    chargeLabel, accountLabel, item.linked ? 'Vinculado a deuda' : null].filter(Boolean);
  const detail = el('span', {}, parts.flatMap((part, index) => index ? [' · ', part] : [part]));
  const title = item.description || item.merchant || item.category || kinds[item.kind];
  const labeledTitle = item.spendingClass ? el('span', {class: 'spending-row-title'}, [
    el('span', {}, title), spendingBadge(item.spendingClass)
  ]) : title;
  return row(labeledTitle, detail,
    (item.kind === 'income' ? '+' : '−') + ctx.money(displayedAmount), actions, item.kind === 'income' ? 'positive' : '');
}

function reportControls(ctx) {
  const year = input('report-year', ctx.reportYear, {
    type: 'number', min: 1900, max: 9998, step: 1, inputmode: 'numeric', required: true
  });
  function applyYear() {
    if (year.reportValidity()) ctx.setReportYear(year.value);
  }
  year.addEventListener('change', applyYear);
  year.addEventListener('keydown', event => {
    if (event.key === 'Enter') applyYear();
  });
  return el('div', {class: 'report-controls', 'data-guide': 'report-period'}, [
    el('div', {class: 'subnav', role: 'group', 'aria-label': 'Período del resumen'},
      [['month', 'Mensual'], ['year', 'Anual']].map(([mode, label]) =>
        button(label, () => ctx.setReportMode(mode), {'aria-pressed': String(ctx.reportMode === mode)}))),
    ctx.reportMode === 'year' ? field('Año', year) : period(ctx)
  ]);
}

function pairChart(ctx, rows, series) {
  const max = rows.reduce((limit, row) => Math.max(limit, ...series.map(item => row[item.key])), 1);
  const legend = el('ul', {class: 'report-legend'}, series.map(item => el('li', {}, [
    el('span', {class: 'report-dot ' + item.style, 'aria-hidden': 'true'}), item.label
  ])));
  const chart = el('ul', {class: 'report-chart'}, rows.map(row => el('li', {}, [
    row.label ? el('strong', {class: 'chart-period'}, row.label) : null,
    el('div', {class: 'chart-bars'}, series.map(item => el('div', {class: 'chart-line'}, [
      el('span', {class: 'sr-only'}, item.label + ' '),
      el('progress', {class: 'report-bar ' + item.style, max, value: row[item.key], 'aria-hidden': 'true'}),
      el('span', {class: 'chart-amount'}, ctx.money(row[item.key]))
    ])))
  ])));
  return el('figure', {class: 'report-figure'}, [legend, chart]);
}

const incomeSeries = [
  {key: 'income', style: 'series-income', label: 'Ingresos'},
  {key: 'expenses', style: 'series-expense', label: 'Gastos'}
];
const budgetSeries = [
  {key: 'planned', style: 'series-income', label: 'Presupuesto'},
  {key: 'actual', style: 'series-expense', label: 'Gasto real total'}
];
const monthName = new Intl.DateTimeFormat('es', {month: 'short', timeZone: 'UTC'});

function incomePlanReport(ctx, report, annual) {
  if (!ctx.access.budgets) return null;
  const withinPlan = annual && report.months < 12;
  return section(annual ? 'Ingresos estimados y recibidos del año' : 'Ingresos estimados y recibidos del mes', [
    report.months ? el('div', {class: 'report-budget-metrics'}, [
      metric(ctx, 'Ingreso estimado', report.expected),
      report.actual !== null ? metric(ctx, 'Ingreso recibido', report.actual) : null,
      report.variance !== null ? metric(ctx, 'Diferencia', report.variance, report.variance < 0 ? 'report-over' : 'report-remaining') : null
    ]) : empty(annual ? 'Aún no hay ingresos estimados para este año.' : 'Aún no hay un ingreso estimado para este mes.'),
    report.months && withinPlan ? muted('Comparación de los ' + report.months + ' de 12 meses con ingreso estimado.') : null,
    report.months && !ctx.access.transactions ? muted('Para ver los ingresos recibidos se necesita permiso de Transacciones.') : null
  ]);
}

function budgetReport(ctx, report, summary, annual, usesPlannedIncome) {
  if (!ctx.access.budgets) return null;
  const actualVisible = ctx.access.transactions;
  const budgetBalance = Math.round((summary.income - report.actual) * 100) / 100;
  const amountLabel = value => value === null ? '—' : ctx.money(value);
  const table = report.rows.length ? el('div', {class: 'report-table-wrap', role: 'region',
    'aria-label': 'Presupuesto por categoría', tabindex: '0'}, el('table', {class: 'report-table'}, [
    el('thead', {}, el('tr', {}, ['Categoría', 'Presupuesto', 'Gasto real', 'Te queda por gastar'].map(label =>
      el('th', {scope: 'col'}, label)))),
    el('tbody', {}, report.rows.map(row => el('tr', {}, [
      el('th', {scope: 'row'}, categoryLabel(row.name, 'expense', ctx.categories)),
      el('td', {}, row.planned === null ? 'Sin presupuesto' : amountLabel(row.planned)),
      el('td', {}, amountLabel(row.actual)),
      el('td', {class: row.remaining < 0 ? 'danger-text' : ''}, amountLabel(row.remaining))
    ])))
  ])) : empty('Aún no hay presupuestos ni gastos en este período.');
  return section('Presupuesto frente al gasto real', [
    !ctx.client && actualVisible ? muted('Las compras cuentan en su categoría. Si vinculaste un préstamo al presupuesto, su cuota cuenta en esa categoría.') : null,
    actualVisible && report.hasBudget ? pairChart(ctx, [report], budgetSeries) : null,
    el('div', {class: 'report-budget-metrics'}, [
      report.hasBudget ? metric(ctx, 'Presupuesto total', report.planned) : null,
      report.hasBudget && actualVisible ? metric(ctx, 'Gasto real total', report.actual) : null,
      report.hasBudget && actualVisible ? metric(ctx,
        report.remaining < 0 ? 'Exceso sobre el presupuesto' : 'Te queda por gastar', Math.abs(report.remaining),
        report.remaining < 0 ? 'report-over' : 'report-remaining') : null,
      actualVisible && report.unplanned > 0 ? metric(ctx, 'Gastos en categorías sin presupuesto', report.unplanned) : null
    ]),
    report.hasBudget && actualVisible ? el('div', {class: 'report-balance-comparison'}, [
      el('h3', {}, 'Balance con presupuesto y balance real'),
      muted(usesPlannedIncome
        ? 'El balance con presupuesto resta los gastos estimados del ingreso estimado. El balance real usa lo que ingresó y lo que gastaste.'
        : 'Ambos usan tus ingresos reales del período. El primero resta el presupuesto de gastos y el segundo resta todos los gastos reales.'),
      el('div', {class: 'report-budget-metrics'}, [
        metric(ctx, 'Balance con presupuesto', report.plannedBalance,
          report.plannedBalance < 0 ? 'report-over' : ''),
        metric(ctx, 'Balance real', budgetBalance, budgetBalance < 0 ? 'report-over' : '')
      ])
    ]) : null,
    annual && report.hasBudget && actualVisible ? muted('El presupuesto anual suma los presupuestos mensuales. El gasto real incluye todas las categorías.') : null,
    !report.hasBudget && actualVisible ? muted('Agrega un presupuesto de gastos en Plan para comparar tu balance.') : null,
    !actualVisible ? muted('Para ver el gasto real se necesita permiso de Transacciones.') : null,
    table
  ]);
}

function editCashOpening(ctx, opening = ctx.cashOpening) {
  edit(ctx, opening ? 'Editar balance inicial' : 'Configurar balance inicial', [
    muted(ctx.settings.detailed_accounts
      ? 'Entra la cantidad que ya tenías al empezar, incluyendo lo que repartirás entre tus cuentas. Después, asigna ese dinero desde la cuenta global en Plan → Cuentas.'
      : 'Entra el dinero que tenías el primer día del mes que escojas. El balance final de cada mes pasa automáticamente al próximo.'),
    field('Mes en que empieza tu balance', input('start_month',
      opening?.start_month.slice(0, 7) || (ctx.reportMode === 'year' ? ctx.reportYear + '-01' : ctx.month),
      {type: 'month', min: '1900-01', max: '9998-12', required: true})),
    field('Dinero disponible al comenzar ese mes', input('amount', opening?.amount, {
      type: 'number', min: '-9999999999.99', max: '9999999999.99', step: '0.01', inputmode: 'decimal', placeholder: '0.00', required: true
    }))
  ], 'cash_openings', opening?.id, values => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(values.start_month)) throw new Error('Selecciona un mes válido.');
    cents(values.amount.replace(/^-/, ''));
    return {start_month: values.start_month + '-01', amount: values.amount};
  }, 'Balance inicial guardado.');
}

function cashBalanceOptions(ctx, annual, report) {
  const {ending, movement, cardPayment} = report;
  const actual = ending ?? movement.cash_balance;
  const projected = (Math.round(actual * 100) - Math.round(cardPayment.remaining * 100)) / 100;
  const appearance = value => value < 0 ? 'balance report-negative' : 'balance';
  const actualCard = metric(ctx, ending === null ? (annual ? 'Movimiento neto del año' : 'Movimiento neto del mes')
    : 'Balance final disponible', actual, appearance(actual));
  const projectedStyle = 'balance cash-projection' + (projected < 0 ? ' cash-projection-shortfall' : '');
  const projectedCard = metric(ctx, ending === null ? 'Movimiento neto si cubres los cargos'
    : 'Dinero disponible si pagas los cargos de la tarjeta', projected, projectedStyle);
  const comparison = el('div', {class: 'cash-options-view', hidden: true}, [
    projectedCard,
    cardPayment.charges > 0 ? muted('Cargos a tarjetas ' + ctx.money(cardPayment.charges)
      + ' · Cubiertos por pagos ya registrados ' + ctx.money(cardPayment.covered)
      + ' · Pago adicional estimado ' + ctx.money(cardPayment.remaining) + '.') : muted('No hay cargos a tarjetas en este período.'),
    muted('Si haces ese pago adicional, los cargos registrados en este período quedarían cubiertos.')
  ]);
  const view = el('div', {class: 'cash-options-view', 'aria-live': 'polite'}, [actualCard, comparison]);
  let scenario = false;
  const currentChoice = button('Balance disponible', () => selectView(false), {'aria-pressed': 'true'});
  const cardChoice = button('Si pago las tarjetas', () => selectView(true), {'aria-pressed': 'false'});
  function selectView(showScenario) {
    scenario = showScenario;
    actualCard.hidden = scenario;
    comparison.hidden = !scenario;
    currentChoice.setAttribute('aria-pressed', String(!scenario));
    cardChoice.setAttribute('aria-pressed', String(scenario));
  }
  let touch;
  view.addEventListener('touchstart', event => {
    const point = event.touches.length === 1 ? event.touches[0] : null;
    touch = point ? {id: point.identifier, x: point.clientX, y: point.clientY} : null;
  }, {passive: true});
  view.addEventListener('touchcancel', () => { touch = null; });
  view.addEventListener('touchend', event => {
    if (!touch) return;
    const point = Array.from(event.changedTouches).find(item => item.identifier === touch.id);
    if (point) {
      const horizontal = Math.abs(point.clientX - touch.x);
      const vertical = Math.abs(point.clientY - touch.y);
      if (horizontal >= 45 && horizontal > vertical * 1.25) selectView(!scenario);
    }
    touch = null;
  }, {passive: true});
  return el('div', {class: 'cash-options'}, [
    el('div', {class: 'subnav', role: 'group', 'aria-label': 'Vista del balance'}, [currentChoice, cardChoice]), view
  ]);
}

function cashReport(ctx, annual) {
  const report = ctx.cash;
  if (!report) return null;
  const {opening, movement, initial, ending, start, carried} = report;
  const canShow = !opening || start;
  const lines = [
    [carried ? 'Balance del ' + (annual ? 'año' : 'mes') + ' anterior' : 'Balance inicial', initial, ''],
    ['Ingresos', movement.income, '+'],
    ['Gastos', movement.expenses, '−'],
    ['Pagos de hipoteca, tarjetas y otras deudas', movement.debt_payments, '−'],
    ['Gastos cargados a deuda', movement.credit_expenses, '+'],
    ['Dinero apartado para ahorrar', movement.saving, '−'],
    ...(movement.account_adjustment ? [['Ajuste por cuentas de ahorros', Math.abs(movement.account_adjustment),
      movement.account_adjustment < 0 ? '−' : '+']] : [])
  ];
  return section('Flujo de efectivo', [
    !ctx.client ? button(opening ? 'Editar balance inicial' : 'Configurar balance inicial',
      () => editCashOpening(ctx, opening), {class: 'quiet', 'data-guide': 'opening'}) : null,
    !opening ? muted('Indica cuánto dinero tenías al iniciar un mes. Desde ahí, el balance final pasa al período siguiente automáticamente.') : null,
    opening && !start ? empty('Tu balance inicial empieza el ' + dateLabel(opening.start_month) + '.') : null,
    opening && start && annual && !start.endsWith('-01')
      ? muted('Este año muestra el flujo desde el ' + dateLabel(opening.start_month) + '.') : null,
    canShow ? el('dl', {class: 'cash-breakdown'}, lines.filter(([, value]) => value !== null)
      .map(([label, value, sign]) => el('div', {}, [
        el('dt', {}, label), el('dd', {}, (value && sign ? sign + ' ' : '') + ctx.money(value))
      ]))) : null,
    canShow ? cashBalanceOptions(ctx, annual, report) : null,
    ending !== null ? muted('Este balance final será el balance inicial del próximo ' + (annual ? 'año.' : 'mes.')) : null,
    canShow ? muted('Una compra con tarjeta ya está en Gastos. Aquí se suma de vuelta porque el dinero sale cuando pagas la deuda.') : null
  ]);
}

function transactionMetric(ctx, kind, label, amount) {
  return button([el('span', {}, label), el('strong', {}, ctx.money(amount)),
    el('span', {class: 'transaction-metric-link'}, 'Ver transacciones')],
  () => ctx.openTransactions(kind), {class: 'metric transaction-metric',
    'aria-label': 'Ver ' + label.toLowerCase() + ' por ' + ctx.money(amount)});
}

export function dashboard(ctx) {
  const annual = ctx.reportMode === 'year';
  const summary = annual ? ctx.annual.summary : ctx.summaries[0];
  const comparison = annual ? ctx.annual.budgetReport : ctx.budgetReport;
  const incomePlan = annual ? ctx.annual.incomePlanReport : ctx.incomePlanReport;
  const usesPlannedIncome = annual ? incomePlan.months === 12 : incomePlan.months > 0;
  const {transactions, debts} = ctx.access;
  const flow = annual ? ctx.annual.monthlyFlow.map(row => ({...row,
    label: monthName.format(new Date(row.month + '-01T00:00:00Z'))})) : [summary];
  return el('div', {class: 'flow report'}, [
    heading(ctx.client ? 'Resumen compartido' : 'Tu resumen', null, reportControls(ctx)),
    ctx.openPasskey && ctx.offerPasskeySetup ? section('Entra más rápido la próxima vez', [
      muted('Guarda una llave de acceso en este equipo. Si tu iPhone tiene Face ID, podrás usarlo para entrar.'),
      el('div', {class: 'actions'}, [
        button('Activar llave de acceso', ctx.openPasskey, {class: 'primary'}),
        button('Ahora no', ctx.dismissPasskeySetup, {class: 'quiet'})
      ])
    ]) : ctx.openPasskey ? el('div', {class: 'actions'}, [
      button('Activar llave de acceso', ctx.openPasskey, {class: 'quiet'})
    ]) : null,
    ctx.client ? muted('Consulta al titular sobre la moneda de estos cantidades.') : null,
    transactions ? section(annual ? 'Ingresos y gastos por mes' : 'Ingresos y gastos del mes', [
      el('div', {class: 'report-budget-metrics report-totals'}, [
        transactionMetric(ctx, 'income', 'Ingresos', summary.income),
        transactionMetric(ctx, 'expense', 'Gastos', summary.expenses),
        metric(ctx, 'Balance de ingresos y gastos', summary.spending_balance,
          summary.spending_balance < 0 ? 'report-spending-balance report-over' : 'report-spending-balance',
          'Ingresos menos gastos.'),
        summary.credit_expenses > 0 ? metric(ctx, 'Gastos pagados con deuda', summary.credit_expenses, 'report-credit',
          'Ten cuidado. Estos gastos ya cuentan en el total y aumentan tu deuda.') : null
      ]),
      flow.some(row => row.income || row.expenses) ? pairChart(ctx, flow, incomeSeries)
        : empty('Aún no hay ingresos ni gastos en este período.')
    ]) : null,
    transactions && debts ? cashReport(ctx, annual) : null,
    ctx.access.budgets ? el('div', {class: 'flow'}, [
      el('h2', {}, 'Presupuesto'),
      incomePlanReport(ctx, incomePlan, annual),
      budgetReport(ctx, comparison, summary, annual, usesPlannedIncome)
    ]) : null,
    !transactions && !ctx.access.budgets ? empty('Puedes consultar los módulos autorizados desde Plan.') : null
  ]);
}

function dialog(title, contents) {
  const modal = el('dialog', {'aria-label': title}, [
    el('header', {class: 'dialog-head'}, [el('h2', {}, title), button('Cerrar', () => modal.close(), {class: 'quiet'})]),
    contents(() => modal.close())
  ]);
  modal.addEventListener('close', () => modal.remove(), {once: true});
  document.querySelector('#app').append(modal);
  modal.showModal();
}

function edit(ctx, title, fields, table, id, transform, done = 'Registro guardado.') {
  const createId = id ? undefined : crypto.randomUUID();
  dialog(title, close => form(fields, 'Guardar', async values => {
    await ctx.api.save(table, transform(values), id, createId);
    close();
    ctx.message(done);
    await ctx.load();
  }, ctx.report));
}

function deleteAction(ctx, table, item, before) {
  return button('Eliminar', () => dialog('¿Eliminar este registro?', close => form([], 'Eliminar', async () => {
    if (before) await before();
    await ctx.api.remove(table, item.id);
    close();
    ctx.message('Registro eliminado.');
    await ctx.load();
  }, ctx.report)), {class: 'quiet danger'});
}



function editMovement(ctx, item = {}, {goal: defaultGoal, debt: defaultDebt} = {}) {
  const kindsForTx = Object.entries(kinds).filter(([key]) => defaultDebt ? key === 'expense' : key !== 'debt_payment');
  const kind = select('kind', kindsForTx, item.kind || (defaultGoal ? 'saving' : 'expense'), true);
  const related = el('div', {class: 'related'});
  function renderRelated() {
    const choices = [...new Set(ctx.categories.filter(c => c.kind === kind.value && c.is_active).map(c => c.name))];
    if (item.kind === kind.value && item.category && !choices.includes(item.category)) choices.unshift(item.category);
    const chosenGoal = item.savings_goal_id || defaultGoal;
    const chosenDebt = item.charged_to_debt_id || defaultDebt || '';
    const debtChoices = ctx.debts.filter(d => d.status === 'active' || d.id === chosenDebt)
      .map(d => [d.id, d.name]);
    const debtField = select('charged_to_debt_id', [['', 'Dinero disponible'], ...debtChoices], chosenDebt);
    const accountField = field(kind.value === 'income' ? 'Cuenta que recibe el dinero' : 'Cuenta de donde sale el dinero',
      select('account_id', accountChoices(ctx, item.account_id), item.account_id || ''));
    accountField.hidden = kind.value === 'expense' && Boolean(chosenDebt);
    debtField.addEventListener('change', () => { accountField.hidden = Boolean(debtField.value); });
    const savingAccounts = ctx.moneyAccounts.filter(account => account.kind === 'savings'
      && (!account.archived || account.id === item.savings_account_id));
    related.replaceChildren(
      field('Categoría', select('category', [['', 'Seleccionar'], ...choices.map(name => [name, categoryIcon(name, kind.value, ctx.categories) + ' ' + name])], item.category, true)),
      ...(kind.value === 'expense' ? [field('¿Qué tipo de gasto fue?', select('spending_type',
        [['', 'Seleccionar'], ...Object.entries(spendingTypes)], item.spending_type, true)),
        field('Forma de pago', debtField),
        defaultDebt ? muted('El gasto se carga a la deuda que selecciones.') : null] : []),
      ...(ctx.settings.detailed_accounts ? [accountField] : []),
      ...(ctx.settings.detailed_accounts && kind.value === 'saving' && savingAccounts.length ? [
        field('Cuenta de ahorros que recibe el dinero', select('savings_account_id',
          [['', 'Sin cuenta de destino'], ...savingAccounts.map(account => [account.id, accountLabel(account)])], item.savings_account_id || ''))
      ] : []),
      ...(kind.value === 'saving' ? [field('Meta de ahorro', select('savings_goal_id', [['', 'Sin meta'],
        ...ctx.goals.filter(goal => goal.status === 'active' || goal.id === chosenGoal).map(goal => [goal.id, goal.name])],
        chosenGoal))] : [])
    );
  }
  kind.addEventListener('change', renderRelated);
  renderRelated();
  edit(ctx, item.id ? 'Editar transacción' : defaultDebt ? 'Registrar compra a crédito' : 'Nueva transacción', [
    field('Tipo', kind),
    field('Fecha', input('occurred_on', item.occurred_on || monthDate(ctx), {type: 'date', required: true})),
    field('Concepto', input('description', item.description || '', {maxlength: 160})),
    field('Cantidad', amount('amount', item.amount)), related
  ], 'transactions', item.id, values => {
    const row = transactionPayload(values);
    const source = ctx.settings.detailed_accounts ? values.account_id || null : item.account_id || null;
    const destination = ctx.settings.detailed_accounts ? values.savings_account_id || null : item.savings_account_id || null;
    if (row.transaction_type === 'saving' && destination && source === destination) {
      throw new Error('Escoge una cuenta de origen diferente a la cuenta de destino.');
    }
    return {...row, account_id: row.charged_to_debt_id ? null : source,
      savings_account_id: row.transaction_type === 'saving' ? destination : null};
  });
}

function monthDate(ctx) {
  const today = localDate();
  return today.startsWith(ctx.month) ? today : ctx.month + '-01';
}

function editPayment(ctx, item = {}, defaultDebt) {
  const debt = select('debt_id', [
    ['', 'Seleccionar'],
    ...ctx.debts.map(entry => [entry.id, entry.name])
  ], item.debt_id || defaultDebt, true);
  const priorAmount = amount('budget_prior_debt_amount', item.budget_prior_debt_amount ?? '0', '0');
  const priorField = field('Abono a deuda anterior (opcional)', priorAmount);

  function showPriorAmount() {
    const isCard = ctx.debts.some(entry => entry.id === debt.value && entry.debt_type === 'credit_card');
    priorField.hidden = !isCard;
    priorAmount.disabled = !isCard;
  }

  debt.addEventListener('change', showPriorAmount);
  showPriorAmount();

  edit(ctx, item.id ? 'Editar pago de deuda' : 'Registrar pago de deuda', [
    field('Deuda', debt),
    field('Fecha', input('movement_date', item.movement_date || monthDate(ctx), {type: 'date', required: true})),
    field('Cantidad pagada', amount('amount', item.amount)),
    priorField,
    ctx.settings.detailed_accounts ? field('Cuenta de donde sale el pago',
      select('account_id', accountChoices(ctx, item.account_id), item.account_id || '')) : null,
    field('Concepto', input('notes', item.notes || '', {maxlength: 160}))
  ], 'debt_movements', item.id, data => {
    const prior = Number(data.budget_prior_debt_amount || 0);
    if (prior > Number(data.amount)) {
      throw new Error('El abono a deuda anterior no puede ser mayor que el pago.');
    }
    return {
      ...data,
      budget_prior_debt_amount: prior,
      account_id: (ctx.settings.detailed_accounts ? data.account_id : item.account_id) || null,
      movement_type: 'payment',
      notes: data.notes.trim() || null
    };
  });
}

function editTransfer(ctx, item = {}, initialAccount = null) {
  const sourceChoices = accountChoices(ctx, item.source_account_id);
  const destinationChoices = accountChoices(ctx, item.destination_account_id);
  edit(ctx, initialAccount ? 'Asignar balance inicial' : item.id ? 'Editar transferencia' : 'Transferir entre cuentas', [
    initialAccount ? muted('Transfiere una parte del balance global a ' + initialAccount.name + '. Se registrará como una transferencia.') : null,
    initialAccount ? null : field('Cuenta de origen', select('source_account_id', sourceChoices, item.source_account_id || '')),
    initialAccount ? null : field('Cuenta de destino', select('destination_account_id', destinationChoices,
      item.id ? item.destination_account_id || '' : destinationChoices[1]?.[0] || '')),
    field('Fecha', input('transfer_date', item.transfer_date || (initialAccount ? ctx.cashOpening.start_month : monthDate(ctx)),
      {type: 'date', min: initialAccount ? ctx.cashOpening.start_month : undefined, required: true})),
    field('Cantidad', amount('amount', item.amount)),
    field('Nota', input('description', item.description || (initialAccount ? 'Asignación de balance inicial' : ''), {maxlength: 160}))
  ], 'account_transfers', item.id, data => {
    if (initialAccount) return {...data, source_account_id: null, destination_account_id: initialAccount.id, description: data.description.trim()};
    if (data.source_account_id === data.destination_account_id) {
      throw new Error('Escoge dos cuentas distintas.');
    }
    return {...data, source_account_id: data.source_account_id || null,
      destination_account_id: data.destination_account_id || null, description: data.description.trim()};
  }, 'Transferencia guardada.');
}

const extensions = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'};

const receiptRows = (ctx, item) => ctx.api.list('receipts', {
  transaction_id: 'eq.' + item.id, order: 'created_at.desc,id.desc'
});

async function dropReceipt(ctx, item) {
  await ctx.api.removeReceipt(item.file_path);
  await ctx.api.remove('receipts', item.id);
}

async function openReceipts(ctx, item) {
  try {
    if (ctx.client && !await ctx.api.rpc('has_advisor_access', {p_client_id: ctx.client, p_permission: 'receipts'})) {
      ctx.message('Este acceso a recibos ya no está activo.');
      return ctx.load();
    }
    const receipts = await receiptRows(ctx, item);
    if (!ctx.api.isCurrent(ctx.user.id) || (ctx.client && !ctx.isCurrentView())) return;
    dialog('Recibos privados', close => {
      const pending = new Map();
      const upload = form([field('JPG, PNG o WebP · hasta 5 MB', input('file', '', {
        type: 'file', accept: Object.keys(extensions).join(','), required: true
      }))], 'Subir recibo', async ({file}) => {
        if (!Object.hasOwn(extensions, file.type) || !file.size || file.size > 5242880) {
          throw new Error('Elige una imagen válida de hasta 5 MB.');
        }
        const key = [file.name, file.size, file.type, file.lastModified].join('/');
        if (!pending.has(key)) pending.set(key, crypto.randomUUID());
        const id = pending.get(key);
        const path = [ctx.user.id, item.id, id + '.' + extensions[file.type]].join('/');
        try {
          await ctx.api.uploadReceipt(path, file);
        } catch (error) {
          if (error.status !== 409 && error.code !== 'Duplicate' && error.code !== 'ResourceAlreadyExists') throw error;
        }
        await ctx.api.save('receipts', {transaction_id: item.id, file_path: path, file_name: file.name,
          file_size: file.size}, undefined, id);
        close();
        ctx.message('Recibo guardado.');
      }, ctx.report);
      return el('div', {class: 'flow'}, [
        list(receipts.map(receipt => row(receipt.file_name || 'Recibo', '', null, [
          button('Descargar', async () => {
            try {
              const blob = await ctx.api.downloadReceipt(receipt.file_path);
              if (!ctx.api.isCurrent(ctx.user.id) || (ctx.client && !ctx.isCurrentView())) return;
              const url = URL.createObjectURL(blob);
              el('a', {href: url, download: receipt.file_name || 'recibo.' + (extensions[blob.type] || 'bin')}).click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
              close();
            } catch (error) {
              close();
              ctx.report(error);
            }
          }, {class: 'quiet'}),
          ctx.client ? null : button('Quitar', () => {
            close();
            dialog('¿Quitar este recibo?', done => form([], 'Quitar', async () => {
              await dropReceipt(ctx, receipt);
              done();
              ctx.message('Recibo quitado.');
            }, ctx.report));
          }, {class: 'quiet danger'})
        ].filter(Boolean))), 'Esta transacción todavía no tiene recibos.'),
        ctx.client ? null : upload
      ]);
    });
  } catch (error) {
    ctx.report(error);
  }
}

function movementActions(ctx, item) {
  const loan = item.loanPayment || (item.loan_principal != null ? item : null);
  const breakdown = loan ? button('Ver desglose', () => dialog('Desglose de pago del préstamo', () =>
    el('dl', {class: 'cash-breakdown'}, loanParts.map(([key, label]) => el('div', {}, [
      el('dt', {}, label), el('dd', {}, ctx.money(loan['loan_' + key]))
    ])))), {class: 'quiet'}) : null;
  if (item.kind === 'transfer') return ctx.client || !ctx.settings.detailed_accounts ? [] : [
    button('Editar', () => editTransfer(ctx, item), {class: 'quiet'}),
    deleteAction(ctx, 'account_transfers', item)
  ];
  if (item.kind === 'debt_payment') return loan ? [breakdown] : ctx.client ? [] : [
    button('Editar', () => editPayment(ctx, item), {class: 'quiet'}), deleteAction(ctx, 'debt_movements', item)];
  const actions = breakdown ? [breakdown] : [];
  if (ctx.access.receipts) actions.push(button('Recibos', () => openReceipts(ctx, item), {class: 'quiet'}));
  if (!ctx.client && !item.linked) actions.push(
    button('Editar', () => editMovement(ctx, item), {class: 'quiet'}),
    deleteAction(ctx, 'transactions', item, async () => {
      for (const receipt of await receiptRows(ctx, item)) await dropReceipt(ctx, receipt);
    })
  );
  return actions;
}

const movementFilters = [['all', 'Todas'], ['income', 'Ingresos'], ['expense', 'Gastos']];

export function movements(ctx) {
  const filter = ctx.access.transactions ? ctx.movementFilter : 'all';
  const isExpense = filter === 'expense';
  const summary = ctx.summaries[0];
  const filterAccounts = ctx.access.transactions && (ctx.settings.detailed_accounts || (ctx.client && ctx.moneyAccounts.length));
  const accountFilter = filterAccounts ? ctx.movementAccount : 'all';
  const inAccount = ctx.transactions.filter(item => filterByAccount(item, accountFilter, ctx.moneyAccounts));
  const add = ctx.client || ctx.movementYear ? null
    : button('Nueva transacción', () => editMovement(ctx), {class: 'primary', 'data-guide': 'new-movement'});
  const entries = inAccount.filter(item => filter === 'all'
    || (item.kind === filter && (!isExpense || item.expenseAmount > 0)));
  const accountTotal = filter !== 'all' && accountFilter !== 'all'
    ? entries.reduce((sum, item) => sum + cents(String(isExpense ? item.expenseAmount : item.amount)), 0) / 100 : null;
  const spendingTotals = accountFilter === 'all' ? ctx.spendingTypesSummary
    : summarizeSpendingTypes(inAccount.filter(item => item.expenseAmount > 0).map(item => ({...item, amount: item.expenseAmount})));
  const accountOptions = [
    ['all', 'Todas las cuentas'], ['global', globalName], ['available', 'Dinero disponible (todas)'],
    ...(ctx.moneyAccounts.some(a => a.kind === 'savings') ? [['savings', 'Todas las cuentas de ahorros']] : []),
    ...ctx.moneyAccounts.map(account => [account.id, accountLabel(account)]),
    ...ctx.debts.map(debt => ['debt:' + debt.id, 'Tarjeta o deuda · ' + debt.name])
  ];
  const accountPicker = select('movement_account', accountOptions, accountFilter);
  accountPicker.id = 'movement-account';
  accountPicker.setAttribute('aria-label', 'Cuenta');
  accountPicker.dataset.guide = 'movement-account';
  accountPicker.addEventListener('change', () => ctx.setMovementAccount(accountPicker.value));
  const periodLabel = ctx.movementYear ? 'Año ' + ctx.movementYear : '';
  return el('div', {class: 'flow'}, [
    heading('Transacciones', 'Ingresos, gastos, ahorros y pagos de deuda.', add),
    el('div', {class: 'toolbar'}, [
      ctx.movementFromSummary ? button('Volver al Resumen', () => ctx.navigate('home'), {class: 'quiet'}) : null,
      ctx.movementYear ? el('strong', {}, periodLabel) : period(ctx),
      ctx.movementYear ? button('Ver por mes', ctx.viewTransactionsByMonth, {class: 'quiet'}) : null,
      filterAccounts ? field('Cuenta', accountPicker) : null,
      !ctx.client && !ctx.movementYear && ctx.settings.detailed_accounts && ctx.moneyAccounts.some(account => !account.archived)
        ? button('Transferir', () => editTransfer(ctx), {class: 'quiet'}) : null
    ]),
    ctx.access.transactions ? el('div', {class: 'subnav movement-filters', role: 'group', 'aria-label': 'Filtrar transacciones'},
      movementFilters.map(([key, label]) => button(label, () => ctx.setMovementFilter(key), {'aria-pressed': String(key === filter)}))) : null,
    filter !== 'all' ? metric(ctx, isExpense ? 'Total de gastos' : 'Total de ingresos',
      accountFilter !== 'all' ? accountTotal : isExpense ? summary.expenses : summary.income) : null,
    ctx.access.transactions && filter !== 'income' ? spendingOverview(ctx, spendingTotals) : null,
    section(ctx.movementYear ? 'Actividad del año' : 'Actividad del mes', [
      list(entries.map(item => movementRow(ctx, item, movementActions(ctx, item), isExpense ? item.expenseAmount : item.amount)),
        filter === 'all' ? 'Todavía no hay transacciones visibles en este período.'
          : isExpense ? 'Todavía no hay gastos en este período.' : 'Todavía no hay ingresos en este período.')
    ])
  ]);
}


export {field, input, amount, select, empty, muted, heading, form, period, row, list, section, dialog, edit, deleteAction,
  editMovement, editPayment, editTransfer, editCashOpening, categoryLabel};
