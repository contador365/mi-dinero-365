import {money, dateLabel, localDate, cents} from './finance.js';
import {el, button, field, input, amount, select, empty, muted, heading, form, period, row, list,
  section, dialog, edit, deleteAction, editMovement} from './screens.js';

const budgetEdit = (ctx, item = {}) => edit(ctx, item.id ? 'Editar presupuesto' : 'Nuevo presupuesto', [
  field('Categoría de gasto', select('category_id', [['', 'Seleccionar'], ...ctx.categories
    .filter(c => c.kind === 'expense').map(c => [c.id, c.name])], item.category_id, true)),
  field('Límite del mes', amount('amount', item.amount))
], 'budgets', item.id, data => ({...data, month: ctx.month + '-01'}));

function budgets(ctx) {
  const noCategory = !ctx.categories.some(c => c.kind === 'expense');
  return section('Presupuestos del mes', [
    el('div', {class: 'toolbar'}, [
      period(ctx), ctx.client ? null : button('Nuevo presupuesto', () => budgetEdit(ctx), {
        class: 'primary', disabled: noCategory
      })
    ]),
    !ctx.client && noCategory ? muted('Crea una categoría de gasto para asignarle un presupuesto.') : null,
    list(ctx.budgets.map(item => row(item.name, money(item.used) + ' usados de ' + money(item.amount),
      money(Number(item.amount) - Number(item.used)), ctx.client ? [] : [
        button('Editar', () => budgetEdit(ctx, item), {class: 'quiet'}),
        deleteAction(ctx, 'budgets', item)
      ], Number(item.used) > Number(item.amount) ? 'danger-text' : 'positive')), 'Aún no hay presupuestos para este mes.')
  ]);
}

const goalEdit = (ctx, item = {}) => edit(ctx, item.id ? 'Editar meta' : 'Nueva meta', [
  field('Nombre', input('name', item.name, {required: true, maxlength: 100})),
  field('Importe objetivo', amount('target', item.target)),
  field('Importe ahorrado', amount('saved', item.saved ?? '0', '0')),
  field('Fecha objetivo', input('due_on', item.due_on || '', {type: 'date'}))
], 'goals', item.id, data => ({...data, name: data.name.trim(), due_on: data.due_on || null}));

function goals(ctx) {
  return section('Metas de ahorro', [
    muted('Actualiza el monto ahorrado al hacer un aporte. Las metas se registran aparte del saldo mensual.'),
    ctx.client ? null : button('Nueva meta', () => goalEdit(ctx), {class: 'primary'}),
    list(ctx.goals.map(item => {
      const progress = Math.min(100, Math.floor(100 * cents(String(item.saved)) / cents(String(item.target))));
      return row([
        item.name,
        el('progress', {max: 100, value: progress, 'aria-label': 'Progreso de ' + item.name}, progress + '%')
      ], money(item.saved) + ' de ' + money(item.target) + (item.due_on ? ' · ' + dateLabel(item.due_on) : ''),
      progress + '%', ctx.client ? [] : [
        button('Editar', () => goalEdit(ctx, item), {class: 'quiet'}), deleteAction(ctx, 'goals', item)
      ], 'positive');
    }), 'Aún no hay metas de ahorro.')
  ]);
}

const debtEdit = (ctx, item = {}) => edit(ctx, item.id ? 'Editar deuda' : 'Nueva deuda', [
  field('Nombre', input('name', item.name, {required: true, maxlength: 100})),
  field('Capital inicial', amount('principal', item.principal))
], 'debts', item.id, data => ({...data, name: data.name.trim()}));

function debts(ctx) {
  return section('Deudas', [
    muted('Registra cada abono como pago de deuda. El interés es gasto y el capital reduce lo adeudado.'),
    ctx.client ? null : button('Nueva deuda', () => debtEdit(ctx), {class: 'primary'}),
    list(ctx.debts.map(item => {
      const credit = Number(item.balance) < 0;
      const detail = 'Capital inicial ' + money(item.principal) + ' · abonado ' + money(item.paid_principal);
      return row(item.name, detail, (credit ? 'A favor ' : 'Pendiente ') + money(Math.abs(item.balance)), ctx.client ? [] : [
        button('Registrar pago', () => editMovement(ctx, {}, item.id), {class: 'quiet'}),
        button('Editar', () => debtEdit(ctx, item), {class: 'quiet'}),
        Number(item.paid_principal) === 0 ? deleteAction(ctx, 'debts', item) : null
      ].filter(Boolean));
    }), 'Aún no hay deudas registradas.')
  ]);
}

const categoryEdit = (ctx, item = {}) => edit(ctx, item.id ? 'Editar categoría' : 'Nueva categoría', [
  field('Nombre', input('name', item.name, {required: true, maxlength: 80})),
  item.id ? null : field('Tipo', select('kind', [['expense', 'Gasto'], ['income', 'Ingreso']], 'expense', true))
], 'categories', item.id, data => ({...data, name: data.name.trim()}));

function categories(ctx) {
  return section('Categorías', [
    ctx.client ? null : button('Nueva categoría', () => categoryEdit(ctx), {class: 'primary'}),
    list(ctx.categories.map(item => row(item.name, item.kind === 'expense' ? 'Gasto' : 'Ingreso', null, ctx.client ? [] : [
      button('Editar', () => categoryEdit(ctx, item), {class: 'quiet'}), deleteAction(ctx, 'categories', item)
    ])), 'Aún no hay categorías.')
  ]);
}

const plans = [
  ['budgets', 'Presupuestos', budgets], ['goals', 'Metas', goals],
  ['debts', 'Deudas', debts], ['categories', 'Categorías', categories]
];

export function planning(ctx) {
  const active = plans.find(([key]) => key === ctx.plan)[2];
  return el('div', {class: 'flow'}, [
    heading('Tu plan', 'Organiza cómo quieres usar tu dinero.'),
    el('nav', {class: 'subnav', 'aria-label': 'Tu plan'}, plans.map(([key, label]) => button(label, () => ctx.setPlan(key), {
      'aria-current': ctx.plan === key ? 'page' : null
    }))),
    active(ctx)
  ]);
}

const prompts = [
  ['Proverbios 21:5', '¿Qué decisión puedes planificar esta semana para acercarte a tu meta?'],
  ['Lucas 14:28', '¿Qué gasto próximo podrías anticipar hoy?'],
  ['1 Timoteo 6:6–8', '¿Qué puedes agradecer hoy? ¿Qué compra puede esperar?']
];

function journalEdit(ctx, item = {}) {
  edit(ctx, item.id ? 'Editar reflexión' : 'Nueva reflexión', [
    field('Fecha', input('reflected_on', item.reflected_on || localDate(), {type: 'date', required: true})),
    field('Tu reflexión', el('textarea', {name: 'entry', rows: 5, maxlength: 3000, required: true}, item.entry || ''))
  ], 'reflections', item.id, data => ({...data, entry: data.entry.trim()}));
}

export function journal(ctx) {
  if (ctx.client) return empty('Las reflexiones están reservadas al titular de la cuenta.');
  const [reference, prompt] = prompts[new Date().getDay() % prompts.length];
  return el('div', {class: 'flow'}, [
    heading('Reflexiones', 'Un espacio privado para escribir.', button('Nueva reflexión', () => journalEdit(ctx), {class: 'primary'})),
    el('aside', {class: 'prompt'}, [el('span', {}, reference), el('p', {}, prompt)]),
    section('Tus notas', [list(ctx.reflections.map(item => row(item.entry, dateLabel(item.reflected_on), null, [
      button('Editar', () => journalEdit(ctx, item), {class: 'quiet'}), deleteAction(ctx, 'reflections', item)
    ])), 'Aún no has escrito una reflexión.')])
  ]);
}

function grantAccess(ctx) {
  const createId = crypto.randomUUID();
  dialog('Autorizar a un CPA', close => form([
    muted('Este permiso da acceso de lectura a movimientos, categorías, presupuestos, metas y deudas. Los recibos y las reflexiones permanecen privados.'),
    field('Identificador del CPA', input('cpa_id', '', {
      required: true, placeholder: 'UUID de su cuenta', autocomplete: 'off',
      pattern: '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
    })),
    field('Etiqueta visible para ambas cuentas', input('label', '', {maxlength: 100, required: true, placeholder: 'Ej. Revisión contable'}))
  ], 'Dar acceso de lectura', async data => {
    await ctx.api.save('cpa_access', {...data, label: data.label.trim()}, undefined, createId);
    close();
    ctx.message('Acceso autorizado.');
    await ctx.load();
  }, ctx.report));
}

function revokeAccess(ctx, grant) {
  dialog('¿Revocar este acceso?', close => form([
    muted('La cuenta autorizada perderá el acceso a futuras consultas.')
  ], 'Revocar acceso', async () => {
    await ctx.api.remove('cpa_access', grant.id);
    close();
    ctx.message('Acceso revocado.');
    await ctx.load();
  }, ctx.report));
}

export function sharing(ctx) {
  const outgoing = ctx.grants.filter(grant => grant.user_id === ctx.user.id);
  const incoming = ctx.grants.filter(grant => grant.cpa_id === ctx.user.id);
  return el('div', {class: 'flow'}, [
    heading('Acceso CPA', 'Comparte tu información financiera con un contador autorizado.',
      button('Autorizar CPA', () => grantAccess(ctx), {class: 'primary'})),
    section('Mi identificador', [
      muted('Comparte este identificador con quien quiera darte acceso como CPA.'),
      el('code', {class: 'identifier'}, ctx.user.id),
      button('Copiar identificador', async () => {
        try {
          await navigator.clipboard.writeText(ctx.user.id);
          ctx.message('Identificador copiado.');
        } catch {
          ctx.message('Selecciona y copia el identificador.');
        }
      }, {class: 'quiet'})
    ]),
    section('Accesos que otorgaste', [list(outgoing.map(grant => row(grant.label, grant.cpa_id, null, [
      button('Revocar', () => revokeAccess(ctx, grant), {class: 'quiet danger'})
    ])), 'Aún no has autorizado a un CPA.')]),
    section('Cuentas que puedes consultar', [list(incoming.map(grant => row(grant.label, 'Solo lectura', null, [
      button('Ver cuenta', () => ctx.setClient(grant.user_id), {class: 'quiet'})
    ])), 'Aún no tienes cuentas compartidas.')])
  ]);
}

