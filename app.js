import {createApi} from './supabase.js';
import {localDate, monthAfter} from './finance.js';
import {el, button, authScreen, dashboard, movements} from './screens.js';
import {planning, journal, sharing} from './planning.js';

const api = createApi();
const app = document.querySelector('#app');
const logout = document.querySelector('#logout');
const notice = document.querySelector('#notice');
const sections = [
  ['home', 'Resumen', '▦', dashboard],
  ['movements', 'Movimientos', '⇄', movements],
  ['plan', 'Plan', '◫', planning],
  ['journal', 'Reflexiones', '✧', journal],
  ['share', 'CPA', '◎', sharing]
];

let user;
let email = '';
let codeSent = false;
let section = 'home';
let plan = 'budgets';
let month = localDate().slice(0, 7);
let client = '';
let generation = 0;
let state = null;
let timer;
let installPrompt;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  if (!user) renderAuth();
});

function message(text) {
  notice.textContent = text;
  notice.hidden = !text;
  clearTimeout(timer);
  if (text) timer = setTimeout(() => { notice.hidden = true; }, 6500);
}

async function exit() {
  generation++;
  state = null;
  user = undefined;
  client = '';
  email = '';
  codeSent = false;
  month = localDate().slice(0, 7);
  section = 'home';
  plan = 'budgets';
  app.replaceChildren();
  renderAuth();
  await api.logout().catch(() => {});
}
logout.addEventListener('click', () => { message('Sesión cerrada.'); void exit(); });

function report(error) {
  if (user && error.status === 401) {
    void exit();
    message('La sesión terminó. Solicita un código nuevo.');
    return;
  }
  const friendly = /fetch|network|load failed/i.test(error.message)
    ? 'Comprueba tu conexión a internet y vuelve a intentar.' : error.message;
  message(friendly || 'No pudimos completar la operación.');
}

function renderAuth() {
  logout.hidden = true;
  app.className = 'auth-layout';
  app.replaceChildren(authScreen({
    email, codeSent, report,
    async send(address) {
      await api.sendCode(address);
      email = address;
      codeSent = true;
      renderAuth();
      document.querySelector('#otp-code')?.focus();
      message('Revisa tu correo para encontrar el código.');
    },
    async verify(token) {
      user = await api.verify(email, token);
      message('');
      await load();
    },
    change() { codeSent = false; renderAuth(); document.querySelector('#email')?.focus(); },
    install: installPrompt ? async () => {
      await installPrompt.prompt();
      installPrompt = undefined;
      renderAuth();
    } : undefined
  }));
}

function skeleton(content) {
  logout.hidden = false;
  app.className = 'app-layout';
  const nav = el('nav', {class: 'navigation', 'aria-label': 'Secciones'}, sections.map(([id, name, icon]) =>
    button([el('span', {'aria-hidden': 'true'}, icon), name], () => navigate(id), {
      'aria-current': id === section ? 'page' : null
    })));
  app.replaceChildren(nav, content);
}

function navigate(id) {
  section = id;
  window.scrollTo({top: 0});
  if (state && !client && id !== 'share') render();
  else void load();
}

function drawLoading() {
  skeleton(el('section', {class: 'content'}, el('p', {role: 'status', class: 'empty'}, 'Cargando tus datos…')));
}

async function load({silent = false} = {}) {
  if (!user) return;
  const current = ++generation;
  const myId = user.id;
  let chosen = client;
  if (!silent || chosen) {
    state = null;
    drawLoading();
  }
  try {
    const grants = await api.list('cpa_access', {order: 'created_at.desc,id.asc'});
    if (current !== generation) return;
    if (chosen && !grants.some(grant => grant.user_id === chosen && grant.cpa_id === myId)) {
      chosen = '';
      client = '';
      message('El acceso a esa cuenta fue revocado.');
    }
    const owner = chosen || myId;
    const owned = {user_id: 'eq.' + owner};
    const period = month + '-01';
    const results = await Promise.all([
      api.list('monthly_summary', {...owned, month: 'eq.' + period}),
      api.list('transactions', {...owned, order: 'occurred_on.desc,id.desc',
        and: '(occurred_on.gte.' + period + ',occurred_on.lt.' + monthAfter(month) + ')'}),
      api.list('categories', {...owned, order: 'name.asc,id.asc'}),
      api.list('budget_usage', {...owned, month: 'eq.' + period, order: 'name.asc,id.asc'}),
      api.list('goals', {...owned, order: 'name.asc,id.asc'}),
      api.list('debt_balances', {...owned, order: 'name.asc,id.asc'}),
      chosen ? [] : api.list('reflections', {...owned, order: 'reflected_on.desc,id.desc'})
    ]);
    if (current !== generation) return;
    const [summaries, transactions, categories, budgets, goals, debts, reflections] = results;
    state = {summaries, transactions, categories, budgets, goals, debts, reflections, grants};
    render();
  } catch (error) {
    if (current !== generation) return;
    state = null;
    report(error);
    if (user) skeleton(el('section', {class: 'content'}, [
      el('p', {class: 'empty'}, 'No pudimos cargar los datos.'),
      button('Reintentar', () => load(), {class: 'primary'})
    ]));
  }
}

function render() {
  const context = {
    ...state, api, user, month, plan, client, report, message, load, navigate,
    setClient(id) { client = id; section = id ? 'home' : 'share'; return load(); },
    setPlan(id) { plan = id; render(); },
    setMonth(value) { if (/^\d{4}-\d{2}$/.test(value)) { month = value; void load(); } }
  };
  const selected = sections.find(([id]) => id === section);
  const child = selected[3](context);
  const alias = state.grants.find(grant => grant.user_id === client)?.label;
  skeleton(el('section', {class: 'content'}, [
    client ? el('aside', {class: 'access-banner'}, [
      el('span', {}, ['Cuenta compartida · ', el('strong', {}, alias || 'Solo lectura')]),
      button('Volver a mi cuenta', () => context.setClient(''), {class: 'quiet'})
    ]) : null,
    child
  ]));
}

window.addEventListener('pagehide', () => {
  if (user) void exit();
});
document.addEventListener('visibilitychange', () => {
  if (!client || !user) return;
  if (document.hidden) {
    generation++;
    state = null;
    drawLoading();
  } else {
    void load();
  }
});
setInterval(() => {
  if (client && user && !document.hidden && state) void load({silent: true});
}, 30000);

renderAuth();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

