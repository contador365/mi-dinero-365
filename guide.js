import {el, button} from './screens.js';

const simpleSteps = [
  {section: 'home', target: 'opening', title: 'Configura tu balance inicial',
    text: 'En Resumen → Flujo de efectivo, toca Configurar balance inicial. Elige el primer mes y entra el dinero que tenías al comenzar. En los meses siguientes verás el Balance del mes anterior.'},
  {section: 'movements', target: 'new-movement', title: 'Registra tus transacciones',
    text: 'Toca Nueva transacción para anotar un ingreso, gasto o ahorro. Clasifica los gastos como Necesidad, Deseo o Impulso. Si pagaste con tarjeta, elige la deuda en Forma de pago.'},
  {section: 'movements', target: 'spending', title: 'Mira en qué se van tus gastos',
    text: 'Estas tres tarjetas muestran cuánto gastaste por clasificación y qué parte representan del total del mes. Cada gasto lleva el mismo distintivo.'},
  {section: 'plan', plan: 'budgets', target: 'income-plan', title: 'Prepara tu presupuesto',
    text: 'Anota cuánto esperas recibir. En Presupuesto de gastos, agrega un límite por categoría. Luego podrás comparar lo estimado con lo real.'},
  {section: 'plan', plan: 'debts', target: 'new-debt', title: 'Lleva el balance de tus deudas',
    text: 'Crea tu tarjeta, hipoteca o préstamo con lo que ya debes. En las hipotecas y préstamos puedes activar el plan de pagos, confirmar cada cuota y probar el ahorro de abonar al principal.'},
  {section: 'plan', plan: 'savings', target: 'new-goal', title: 'Crea una meta de ahorro',
    text: 'Ponle un nombre y una cantidad que quieres ahorrar. Usa Registrar aporte o vincula una transacción de ahorro para ver cuánto has avanzado.'},
  {section: 'share', target: 'advisor', title: 'Comparte con tu asesor si lo necesitas',
    text: 'En CPA puedes elegir un asesor activo y decidir qué podrá consultar. Desde la misma pantalla puedes revocar el acceso.'},
  {section: 'home', target: 'report-period', title: 'Revisa cómo vas',
    text: 'Cambia entre Mensual y Anual para ver tus ingresos, gastos, flujo y presupuesto. Puedes volver a este recorrido desde Guía.'}
];

const detailedSteps = [
  {...simpleSteps[0], text: 'Entra una sola vez el total que ya tenías, incluyendo el dinero que vas a repartir entre tus cuentas. Los próximos meses mostrarán el Balance del mes anterior. También puedes configurarlo desde Plan → Cuentas.'},
  {section: 'plan', plan: 'accounts', target: 'account-setup', title: 'Crea tus cuentas y reparte el balance',
    text: 'Toca Nueva cuenta. Luego usa Asignar balance inicial junto a la cuenta que creaste. El dinero sale de la cuenta global y pasa a la cuenta elegida mediante una transferencia.'},
  {section: 'movements', target: 'movement-account', title: 'Busca transacciones por cuenta',
    text: 'Cuando registres una transacción, escoge la cuenta de origen o destino. Usa el filtro Cuenta para consultar lo que pasó en una cuenta específica.'},
  {section: 'plan', plan: 'accounts', target: 'account-setup', title: 'Administra las cuentas que ya no usas',
    text: 'Archiva una cuenta para quitarla de las opciones de registro y conservar su historial. Si la cuenta nunca se usó, puedes eliminarla luego de confirmar.'},
  ...simpleSteps.slice(1)
];

const preferenceKey = (id, detailed) => 'mi-dinero-365:guia:v1:' + id + (detailed ? ':cuentas' : '');

export function createGuide({goTo, focusButton}) {
  let index = -1;
  let owner = '';
  let steps = simpleSteps;
  let announce = false;
  let panel;
  let highlight;

  function clearDecoration() {
    panel?.remove();
    highlight?.classList.remove('guide-highlight');
    panel = undefined;
    highlight = undefined;
  }

  function isDismissed(key) {
    try { return Boolean(localStorage.getItem(key)); }
    catch { return false; }
  }

  function stop({remember = false, focus = false} = {}) {
    if (remember && owner) {
      try { localStorage.setItem(owner, 'hidden'); }
      catch { /* The guide still closes for this session. */ }
    }
    index = -1;
    owner = '';
    announce = false;
    clearDecoration();
    if (focus) focusButton();
  }

  function move(next) {
    index = next;
    announce = true;
    goTo(steps[index]);
  }

  function start(id, {auto = false, detailed = false} = {}) {
    const key = preferenceKey(id, detailed);
    if (auto && isDismissed(key)) return;
    steps = detailed ? detailedSteps : simpleSteps;
    owner = key;
    index = 0;
    announce = true;
    if (!auto) goTo(steps[index]);
  }

  function render(root, section, plan) {
    clearDecoration();
    const step = steps[index];
    if (!step || step.section !== section || (step.plan && step.plan !== plan)) return;

    const target = root.querySelector('[data-guide="' + step.target + '"]');
    const anchor = target?.closest('.panel, .page-heading') || root.firstElementChild;
    if (!anchor) return;
    const title = el('h2', {id: 'guide-title', tabindex: '-1', 'aria-describedby': 'guide-instruction'}, step.title);
    panel = el('aside', {class: 'guide-panel', 'aria-labelledby': 'guide-title'}, [
      el('div', {class: 'guide-heading'}, [
        el('span', {class: 'guide-progress'}, 'Paso ' + (index + 1) + ' de ' + steps.length),
        button('Cerrar', () => stop({focus: true}), {class: 'quiet', 'aria-label': 'Cerrar guía'})
      ]),
      title,
      el('p', {id: 'guide-instruction'}, step.text),
      el('div', {class: 'guide-actions'}, [
        button('No mostrar más', () => stop({remember: true, focus: true}), {class: 'quiet'}),
        el('div', {class: 'guide-navigation'}, [
          index > 0 ? button('Anterior', () => move(index - 1), {class: 'quiet'}) : null,
          index < steps.length - 1 ? button('Siguiente', () => move(index + 1), {class: 'primary'})
            : button('Finalizar', () => stop({remember: true, focus: true}), {class: 'primary'})
        ])
      ])
    ]);
    anchor.before(panel);
    if (target) {
      highlight = target;
      highlight.classList.add('guide-highlight');
    }
    if (announce) {
      announce = false;
      const current = panel;
      requestAnimationFrame(() => {
        if (!current.isConnected || panel !== current) return;
        current.scrollIntoView({block: 'start'});
        title.focus({preventScroll: true});
      });
    }
  }

  return {
    start, stop, render,
    active: () => index >= 0,
    matches: (section, plan) => {
      const step = steps[index];
      return !step || (step.section === section && (!step.plan || step.plan === plan));
    }
  };
}
