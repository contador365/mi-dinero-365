import {kinds, money, localDate, dateLabel, cents, movement} from './finance.js';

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
  type: 'number', min: minimum, max: '9999999999.99', step: '0.01', inputmode: 'decimal', required: true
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

export function authScreen({email, codeSent, send, verify, change, report, install}) {
  const authForm = codeSent
    ? form([field('Código de verificación', input('token', '', {
      id: 'otp-code', inputmode: 'numeric', autocomplete: 'one-time-code',
      pattern: '[0-9]{6,10}', maxlength: 10, required: true
    }))], 'Entrar', ({token}) => verify(token), report)
    : form([field('Correo electrónico', input('email', email, {
      id: 'email', type: 'email', autocomplete: 'email', placeholder: 'tu@correo.com', required: true
    }))], 'Enviarme un código', ({email: address}) => send(address.trim()), report);
  return el('div', {class: 'welcome'}, [
    el('section', {class: 'welcome-hero'}, [
      el('div', {class: 'rings', 'aria-hidden': 'true'}, [el('i'), el('i'), el('i')]),
      el('img', {src: './icons/icon-192.png', width: '68', height: '68', alt: ''}),
      el('h1', {}, ['Administra con ', el('em', {}, 'propósito.')]),
      el('p', {}, 'Tus ingresos, gastos y metas, en un solo lugar.'),
      el('ul', {class: 'hero-list'}, ['Organiza tus movimientos', 'Planifica tus próximos pasos', 'Reflexiona sobre tus decisiones'].map(
        label => el('li', {}, [el('span', {'aria-hidden': 'true'}, '✓'), label])))
    ]),
    el('section', {class: 'welcome-auth'}, [
      el('h2', {}, codeSent ? 'Verifica tu correo' : 'Entra a tu cuenta'),
      muted(codeSent ? 'Enviamos un código a ' + email + '.' : 'Usa tu correo para iniciar sesión o crear una cuenta.'),
      authForm,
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

function metric(label, value, className = '') {
  return el('div', {class: 'metric ' + className}, [el('span', {}, label), el('strong', {}, money(value))]);
}

function movementRow(ctx, item, actions = []) {
  const category = ctx.categories.find(c => c.id === item.category_id)?.name;
  const debt = ctx.debts.find(d => d.id === item.debt_id)?.name;
  const detail = [dateLabel(item.occurred_on), category || debt || kinds[item.kind]].join(' · ');
  return row(item.description, detail, (item.kind === 'income' ? '+' : '−') + money(item.amount),
    actions, item.kind === 'income' ? 'positive' : '');
}

export function dashboard(ctx) {
  const summary = ctx.summaries[0] || {};
  return el('div', {class: 'flow'}, [
    heading('Tu resumen', 'Lo que entró y salió durante el mes.', period(ctx)),
    el('div', {class: 'metrics'}, [
      metric('Saldo del mes', summary.cash_balance, 'balance'),
      metric('Ingresos', summary.income), metric('Gastos con intereses', summary.expenses),
      metric('Capital de deuda pagado', summary.debt_principal)
    ]),
    section('Movimientos recientes', [
      list(ctx.transactions.slice(0, 5).map(item => movementRow(ctx, item)), 'Este mes aún no tiene movimientos.'),
      button('Ver movimientos', () => ctx.navigate('movements'), {class: 'quiet'})
    ])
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

function editMovement(ctx, item = {}, initialDebt) {
  const chosen = item.kind || (initialDebt ? 'debt_payment' : 'expense');
  const kind = select('kind', Object.entries(kinds), chosen, true);
  const related = el('div', {class: 'related'});
  function renderRelated() {
    related.replaceChildren(...(kind.value === 'debt_payment' ? [
      field('Deuda', select('debt_id', [['', 'Seleccionar'], ...ctx.debts.map(d => [d.id, d.name])],
        item.debt_id || initialDebt, true)),
      field('Interés incluido en el pago', amount('interest', item.interest ?? '0', '0'))
    ] : [
      field('Categoría', select('category_id', [['', 'Sin categoría'], ...ctx.categories
        .filter(c => c.kind === kind.value).map(c => [c.id, c.name])], item.category_id))
    ]));
  }
  kind.addEventListener('change', renderRelated);
  renderRelated();
  edit(ctx, item.id ? 'Editar movimiento' : 'Nuevo movimiento', [
    field('Tipo', kind),
    field('Fecha', input('occurred_on', item.occurred_on || (localDate().startsWith(ctx.month) ? localDate() : ctx.month + '-01'), {type: 'date', required: true})),
    field('Concepto', input('description', item.description || (initialDebt ? 'Pago de deuda' : ''), {maxlength: 160, required: true})),
    field('Importe total', amount('amount', item.amount)),
    related
  ], 'transactions', item.id, movement);
}

const receiptExtensions = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf'};
function receipt(ctx, item) {
  dialog('Recibo privado', close => {
    const file = input('file', '', {type: 'file', accept: Object.keys(receiptExtensions).join(','), required: true});
    const receiptArgs = [ctx.user.id, item.id];
    const receiptStatus = el('p', {class: 'form-problem', role: 'status', hidden: true});
    return el('div', {class: 'flow'}, [
      form([field('JPG, PNG, WebP o PDF · hasta 5 MB', file)], 'Subir o reemplazar', async ({file}) => {
        if (!Object.hasOwn(receiptExtensions, file.type) || !file.size || file.size > 5242880) {
          throw new Error('Elige un archivo válido de hasta 5 MB.');
        }
        await ctx.api.uploadReceipt(...receiptArgs, file);
        ctx.message('Recibo guardado.');
        close();
      }, ctx.report),
      el('div', {class: 'actions'}, [
        button('Descargar', async () => {
          try {
            const blob = await ctx.api.downloadReceipt(...receiptArgs);
            const url = URL.createObjectURL(blob);
            el('a', {href: url, download: 'recibo.' + (receiptExtensions[blob.type] || 'bin')}).click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } catch (error) {
            if ([400, 404].includes(error.status)) {
              receiptStatus.textContent = 'Este movimiento no tiene un recibo disponible.';
              receiptStatus.hidden = false;
            } else {
              receiptStatus.textContent = 'No se pudo descargar el recibo.';
              receiptStatus.hidden = false;
              ctx.report(error);
            }
          }
        }, {class: 'quiet'}),
        button('Quitar recibo', () => {
          close();
          dialog('¿Quitar el recibo?', finish => form([], 'Quitar recibo', async () => {
            await ctx.api.removeReceipt(...receiptArgs);
            ctx.message('Recibo quitado.');
            finish();
          }, ctx.report));
        }, {class: 'quiet danger'})
      ]), receiptStatus
    ]);
  });
}

export function movements(ctx) {
  const add = ctx.client ? null : button('Nuevo movimiento', () => editMovement(ctx), {class: 'primary'});
  return el('div', {class: 'flow'}, [
    heading('Movimientos', 'Ingresos, gastos y pagos de deuda.', add),
    el('div', {class: 'toolbar'}, [period(ctx)]),
    section('Actividad del mes', [list(ctx.transactions.map(item => movementRow(ctx, item, ctx.client ? [] : [
      button('Editar', () => editMovement(ctx, item), {class: 'quiet'}),
      button('Recibo', () => receipt(ctx, item), {class: 'quiet'}),
      deleteAction(ctx, 'transactions', item, () => ctx.api.removeReceipt(ctx.user.id, item.id))
    ])), 'Este mes aún no tiene movimientos.')])
  ]);
}


export {field, input, amount, select, empty, muted, heading, form, period, row, list, section, dialog, edit, deleteAction, editMovement};
