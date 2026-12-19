import {
  el, button, field, input, amount, select, empty, muted,
  section, edit, row, list, deleteAction
} from './screens.js';

const kinds = [
  ['category', 'Categoría de gasto'],
  ['debt', 'Deuda'],
  ['goal', 'Meta de ahorro']
];

const cents = value => Math.round(Number(value) * 100);

function editLine(ctx, item = {}) {
  const categories = ctx.categories
    .filter(category => category.kind === 'expense' && category.is_active)
    .map(category => [category.name.trim().toLowerCase(), category.name]);

  const sources = {
    category: [...new Map(categories)],
    debt: ctx.debts.map(debt => [debt.id, debt.name]),
    goal: ctx.goals.map(goal => [goal.id, goal.name])
  };
  const available = kinds.filter(([key]) => sources[key].length || key === item.kind);
  const kind = select('kind', available, item.kind || available[0]?.[0], true);
  const target = el('div', {});

  function updateTarget() {
    const choices = [...sources[kind.value]];
    const selected = kind.value === item.kind ? item.target : '';
    if (selected && !choices.some(([id]) => id === selected)) {
      choices.unshift([selected, item.label]);
    }
    target.replaceChildren(field('Vincular a', select(
      'target', [['', 'Seleccionar'], ...choices], selected, true
    )));
  }

  kind.addEventListener('change', updateTarget);
  updateTarget();

  edit(ctx, item.id ? 'Editar línea de efectivo' : 'Nueva línea de efectivo', [
    field('Nombre de la línea', input('label', item.label || '', {required: true, maxlength: 80})),
    field('Tipo de línea', kind),
    target,
    field('Cantidad planificada del mes', amount('planned', item.planned))
  ], 'cash_budget_lines', item.id, values => ({
    ...values, label: values.label.trim(), budget_month: ctx.month + '-01'
  }), 'Línea de efectivo guardada.');
}

export function cashBudget(ctx) {
  const results = el('div', {class: 'flow'}, muted('Cargando el presupuesto de efectivo…'));
  const canAdd = ctx.categories.some(category => category.kind === 'expense' && category.is_active)
    || ctx.debts.length > 0 || ctx.goals.length > 0;

  async function load() {
    try {
      const items = await ctx.api.rpc('cash_budget_month', {p_month: ctx.month + '-01'});
      if (!results.isConnected) return;

      const total = key => items.reduce((sum, item) => sum + cents(item[key]), 0) / 100;
      const rows = items.map(item => {
        const left = (cents(item.planned) - cents(item.actual)) / 100;
        return row(item.label, ctx.money(item.actual) + ' usados de ' + ctx.money(item.planned),
          ctx.money(left), [
            button('Editar', () => editLine(ctx, item), {class: 'quiet'}),
            deleteAction(ctx, 'cash_budget_lines', item)
          ], left < 0 ? 'danger-text' : 'positive');
      });

      const contents = [list(rows, 'Todavía no tienes líneas de efectivo este mes.')];
      if (items.length) {
        contents.unshift(muted('Total de estas líneas · ' + ctx.money(total('actual'))
          + ' usados de ' + ctx.money(total('planned'))));
      }
      results.replaceChildren(...contents);
    } catch {
      if (results.isConnected) {
        results.replaceChildren(empty('No pudimos cargar el presupuesto de efectivo.'),
          button('Reintentar', load, {class: 'quiet'}));
      }
    }
  }

  void load();
  return section('Presupuesto de efectivo', [
    muted('Planifica gastos pagados con efectivo, pagos de deuda y aportes a metas.'),
    button('Nueva línea de efectivo', () => editLine(ctx), {class: 'primary', disabled: !canAdd}),
    results
  ]);
}
