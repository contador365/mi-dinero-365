import './release.js';
import {createApi} from './supabase.js';
import {localDate, moneyFormatter} from './finance.js';
import {loadAccount} from './data.js';
import {el, button, authScreen, dashboard, movements, dialog, form, muted} from './screens.js';
import {supportsPasskeys} from './passkeys.js';
import {planning, journal, sharing} from './planning.js';
import {cpaInbox} from './cpa-inbox.js';

import {createGuide} from './guide.js';

const api = createApi();
const app = document.querySelector('#app');
const logout = document.querySelector('#logout');
const guideButton = document.querySelector('#guide');
const inboxButton = document.querySelector('#cpa-bell');
const inboxCount = document.querySelector('#cpa-bell-count');
const notice = document.querySelector('#notice');
const sections = [
  ['home', 'Resumen', '▦', dashboard],
  ['movements', 'Transacciones', '⇄', movements],
  ['plan', 'Plan', '◫', planning],
  ['journal', 'Reflexiones', '✧', journal],
  ['share', 'CPA', '◎', sharing]
];

let user;
let email = '';
let codeSent = false;
let inboxEntry = location.hash === '#consultas' ? 'list' : '';
let section = inboxEntry ? 'share' : 'home';
let badgeRequest = 0;
let plan = 'budgets';
let month = localDate().slice(0, 7);
let reportMode = 'month';
let reportYear = month.slice(0, 4);
let movementYear = null;
let movementAccount = 'all';
let movementFilter = 'all';
let movementFromSummary = false;
let focusMovementHeading = false;
let client = '';
let generation = 0;
let state = null;
let timer;
let installPrompt;
let offerGuide = false;
let journalDay = '';
let restoring = true;
const passkeysAvailable = supportsPasskeys();
const passkeyPreference = 'mi-dinero-365:llave-usada';
let usedPasskey = false;
let offerPasskeySetup = false;
try { usedPasskey = localStorage.getItem(passkeyPreference) === '1'; } catch { /* Storage can be disabled. */ }

function rememberPasskey() {
  usedPasskey = true;
  offerPasskeySetup = false;
  try { localStorage.setItem(passkeyPreference, '1'); } catch { /* The sign-in still works. */ }
}
const guide = createGuide({
  goTo(step) {
    if (step.plan) plan = step.plan;
    if (step.target === 'opening') reportMode = 'month';
    navigate(step.section, {fromGuide: true});
  },
  focusButton() { guideButton.focus(); }
});
function openGuide() {
  if (user && state && !client) guide.start(user.id, {detailed: state.settings.detailed_accounts});
}
guideButton.addEventListener('click', openGuide);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && guide.active() && !document.querySelector('dialog[open]')) {
    guide.stop({focus: true});
  }
});
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  if (!user && !restoring) renderAuth();
});

function message(text) {
  notice.textContent = text;
  notice.hidden = !text;
  clearTimeout(timer);
  if (text) timer = setTimeout(() => { notice.hidden = true; }, 6500);
}

async function refreshInboxBadge() {
  if (!user) return;
  const request = ++badgeRequest;
  const own = user.id;
  try {
    const count = Number(await api.rpc('md365_cpa_unread', {}));
    if (own !== user?.id || request !== badgeRequest) return;
    inboxCount.hidden = !(count > 0);
    inboxCount.textContent = count > 99 ? '99+' : String(count);
    inboxButton.setAttribute('aria-label', count > 0 ? 'Avisos CPA · ' + count + ' sin leer' : 'Avisos CPA');
  } catch { /* The inbox can be retried independently of the financial data. */ }
}

function openInbox(entry = 'list') {
  if (!user) return;
  guide.stop();
  const wasShared = Boolean(client);
  inboxEntry = entry;
  client = '';
  section = 'share';
  window.scrollTo({top: 0});
  if (state && !wasShared) render();
  else void load();
}

inboxButton.addEventListener('click', () => openInbox('unread'));

async function exit() {
  guide.stop();
  offerGuide = false;
  offerPasskeySetup = false;
  generation++;
  state = null;
  user = undefined;
  client = '';
  email = '';
  codeSent = false;
  month = localDate().slice(0, 7);
  reportMode = 'month';
  reportYear = month.slice(0, 4);
  movementYear = null;
  movementFilter = 'all';
  movementAccount = 'all';
  movementFromSummary = false;
  focusMovementHeading = false;
  section = 'home';
  inboxEntry = '';
  inboxCount.hidden = true;
  inboxButton.setAttribute('aria-label', 'Avisos CPA');
  plan = 'budgets';
  app.replaceChildren();
  renderAuth();
  await api.logout().catch(() => {});
}
logout.addEventListener('click', () => { message('Sesión cerrada.'); void exit(); });

function report(error) {
  if (user && error.status === 401) {
    void exit();
    message('La sesión terminó. Vuelve a entrar con tu llave de acceso o con el código por correo.');
    return;
  }
  const friendly = /fetch|network|load failed/i.test(error.message)
    ? 'Comprueba tu conexión a internet y vuelve a intentar.' : error.message;
  message(friendly || 'No pudimos completar la operación.');
}

function renderAuth() {
  logout.hidden = true;
  guideButton.hidden = true;
  inboxButton.hidden = true;
  app.className = 'auth-layout';
  app.replaceChildren(authScreen({
    email, codeSent, report, usedPasskey,
    passkey: passkeysAvailable ? async () => {
      user = await api.signInWithPasskey();
      rememberPasskey();
      offerGuide = true;
      message('');
      await load();
    } : undefined,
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
      offerGuide = true;
      offerPasskeySetup = passkeysAvailable && !usedPasskey;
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

function openPasskey() {
  dialog('Activar llave de acceso', close => form([
    muted('Guarda una llave para entrar con Face ID u otro método de desbloqueo de tu equipo. Todavía podrás usar el código por correo.')
  ], 'Guardar llave de acceso', async () => {
    await api.registerPasskey();
    rememberPasskey();
    close();
    if (state) render();
    message('Llave guardada. Ya puedes usarla para entrar.');
  }, report));
}

function skeleton(content) {
  logout.hidden = false;
  guideButton.hidden = Boolean(client);
  inboxButton.hidden = false;
  app.className = 'app-layout';
  const nav = el('nav', {class: 'navigation', 'aria-label': 'Secciones'}, sections.map(([id, name, icon]) =>
    button([el('span', {'aria-hidden': 'true'}, icon), name], () => navigate(id), {
      'aria-current': id === section ? 'page' : null
    })));
  app.replaceChildren(nav, content);
}

function navigate(id, {fromGuide = false, keepFilters = false} = {}) {
  inboxEntry = '';
  if (location.hash === '#consultas') {
    history.replaceState(null, '', location.pathname + location.search);
  }
  if (id === 'movements' && !keepFilters && (section !== 'movements' || fromGuide)) {
    movementYear = null;
    movementFilter = 'all';
    movementAccount = 'all';
    movementFromSummary = false;
  }
  if (!fromGuide && !guide.matches(id, plan)) guide.stop();
  section = id;
  window.scrollTo({top: 0});
  if (state && !client && !['home', 'journal', 'share'].includes(id)
      && (state.detailYear === (id === 'movements' ? movementYear : null))
      && !(id === 'plan' && ['accounts', 'debts'].includes(plan))) render();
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
    const year = section === 'home' && reportMode === 'year' ? reportYear : null;
    const detailYear = section === 'movements' ? movementYear : null;
    const account = await loadAccount(api, myId, chosen, month, section === 'share', year, section === 'home', detailYear,
      section === 'plan' && plan === 'accounts', section === 'plan' && plan === 'debts');
    if (current !== generation) return;
    if (chosen && !account.client) message('Esta autorización ya no está activa.');
    client = account.client;
    state = account;
    render();
    void refreshInboxBadge();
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
  if (section === 'journal') journalDay = localDate();
  if (offerGuide) {
    offerGuide = false;
    if (section === 'home' && !client) guide.start(user.id, {auto: true, detailed: state.settings.detailed_accounts});
  }
  const view = generation;
  const context = {
    ...state, api, user, month, plan, client, reportMode, reportYear, report, message, load, navigate,
    movementYear, movementFilter, movementFromSummary, movementAccount,
    openGuide, openPasskey: passkeysAvailable && !client ? openPasskey : null, offerPasskeySetup,
    openInbox, inboxEntry, refreshInboxBadge,
    closeInbox() { navigate('share'); },
    dismissPasskeySetup() {
      offerPasskeySetup = false;
      render();
    },
    openTransactions(filter) {
      movementYear = reportMode === 'year' ? reportYear : null;
      movementFilter = filter;
      movementAccount = 'all';
      movementFromSummary = true;
      focusMovementHeading = true;
      navigate('movements', {keepFilters: true});
    },
    openAccount(value) {
      movementYear = null;
      movementFilter = 'all';
      movementAccount = value;
      movementFromSummary = false;
      focusMovementHeading = true;
      navigate('movements', {keepFilters: true});
    },
    setMovementAccount(value) {
      movementAccount = value;
      render();
      app.querySelector('#movement-account')?.focus({preventScroll: true});
    },
    setMovementFilter(value) {
      movementFilter = value;
      render();
      app.querySelector('[aria-label="Filtrar transacciones"] [aria-pressed="true"]')?.focus({preventScroll: true});
    },
    viewTransactionsByMonth() {
      if (!movementYear) return;
      if (month.slice(0, 4) !== movementYear) month = movementYear + '-01';
      movementYear = null;
      focusMovementHeading = true;
      void load();
    },
    money: moneyFormatter(state.currency),
    isCurrentView: () => generation === view,
    setClient(id) { guide.stop(); client = id; section = id ? 'home' : 'share'; return load(); },
    setPlan(id) {
      if (!guide.matches(section, id)) guide.stop();
      plan = id;
      if (['accounts', 'debts'].includes(id)) void load();
      else render();
    },
    setMonth(value) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value) || value === month) return;
      month = value;
      reportYear = month.slice(0, 4);
      void load();
    },
    setReportMode(value) {
      if (value === reportMode) return;
      reportMode = value;
      void load();
    },
    setReportYear(value) {
      if (!/^\d{4}$/.test(value) || Number(value) < 1900 || Number(value) > 9998 || value === reportYear) return;
      reportYear = value;
      void load();
    }
  };
  const selected = sections.find(([id]) => id === section);
  const child = section === 'share' && inboxEntry ? cpaInbox(context) : selected[3](context);
  const alias = state.alias;
  skeleton(el('section', {class: 'content'}, [
    client ? el('aside', {class: 'access-banner'}, [
      el('span', {}, ['Cuenta compartida · ', el('strong', {}, alias || 'Titular sin nombre')]),
      button('Volver a mi cuenta', () => context.setClient(''), {class: 'quiet'})
    ]) : null,
    child
  ]));
  if (!client) guide.render(app.querySelector('.content'), section, plan);
  if (section === 'movements' && focusMovementHeading) {
    focusMovementHeading = false;
    const heading = app.querySelector('.page-heading h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({preventScroll: true});
    }
  }
}

window.addEventListener('pagehide', () => {
  if (!user) return;
  generation++;
  state = null;
  guide.stop();
  app.replaceChildren();
  message('');
});
window.addEventListener('pageshow', event => {
  if (event.persisted && user) void load();
});
window.addEventListener('hashchange', () => {
  if (location.hash !== '#consultas') return;
  if (user) openInbox();
  else {
    inboxEntry = 'list';
    section = 'share';
  }
});
function refreshJournalDay() {
  if (section === 'journal' && state && journalDay !== localDate()) render();
}

document.addEventListener('visibilitychange', () => {
  if (!user) return;
  if (!document.hidden) void refreshInboxBadge();
  if (!client) {
    if (!document.hidden) refreshJournalDay();
    return;
  }
  if (document.hidden) {
    generation++;
    state = null;
    drawLoading();
  } else {
    void load();
  }
});
setInterval(() => {
  if (!user || document.hidden || !state) return;
  if (!client) void refreshInboxBadge();
  if (client) void load({silent: true});
  else refreshJournalDay();
}, 30000);

async function initialize() {
  app.className = 'auth-layout';
  app.replaceChildren(el('p', {role: 'status'}, 'Verificando tu sesión…'));
  try {
    user = await api.restore();
  } catch (error) {
    report(error);
  } finally {
    restoring = false;
  }
  if (user) await load();
  else renderAuth();
}

void initialize();

function watchAppUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const workers = navigator.serviceWorker;
  const current = globalThis.MD365_RELEASE;
  const banner = document.querySelector('#app-update');
  const reload = document.querySelector('#reload-update');
  const checkButton = document.querySelector('#check-update');
  if (!banner || !reload || !checkButton) return;
  let newer = 0;
  let previousCheck = 0;
  let checking;

  const register = version => workers.register('./sw.js?release=' + version, {updateViaCache: 'none'});
  const controls = version => workers.controller &&
    new URL(workers.controller.scriptURL).searchParams.get('release') === String(version);

  async function publishedRelease() {
    const url = new URL('./release.js', import.meta.url);
    url.searchParams.set('check', Date.now());
    const response = await fetch(url, {cache: 'no-store', credentials: 'omit'});
    const version = response.ok && (await response.text()).match(/^globalThis\.MD365_RELEASE = (\d+);$/m);
    if (!version) throw new Error('No se pudo verificar la versión publicada.');
    return Number(version[1]);
  }

  async function check(manual = false) {
    if (!manual && (document.hidden || !navigator.onLine || Date.now() - previousCheck < 30000)) return;
    previousCheck = Date.now();
    checking ??= publishedRelease().finally(() => { checking = undefined; });
    try {
      const latest = await checking;
      newer = latest > current ? latest : 0;
      banner.hidden = !newer;
      if (!newer && manual) message('Ya tienes la versión más reciente.');
      if (!workers.controller && !newer) await register(current);
    } catch {
      if (manual) message('No pudimos buscar una actualización. Comprueba tu conexión y vuelve a intentar.');
    }
  }

  function waitForVersion(version) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        workers.removeEventListener('controllerchange', ready);
        reject(new Error('La versión todavía se está preparando.'));
      }, 15000);
      function ready() {
        if (!controls(version)) return;
        workers.removeEventListener('controllerchange', ready);
        clearTimeout(timer);
        resolve();
      }
      workers.addEventListener('controllerchange', ready);
      ready();
    });
  }

  checkButton.hidden = false;
  checkButton.addEventListener('click', () => { void check(true); });
  reload.addEventListener('click', async () => {
    const target = newer;
    if (!target) return;
    reload.disabled = true;
    reload.textContent = 'Actualizando…';
    try {
      if (!controls(target)) await register(target);
      await waitForVersion(target);
      window.location.reload();
    } catch {
      reload.disabled = false;
      reload.textContent = 'Actualizar ahora';
      message('La versión nueva todavía no se pudo instalar. Intenta otra vez en unos segundos.');
    }
  });
  document.addEventListener('visibilitychange', () => { void check(); });
  window.addEventListener('pageshow', () => { void check(); });
  window.addEventListener('online', () => {
    previousCheck = 0;
    void check();
  });
  setInterval(() => { void check(); }, 60000);
  void check();
}

watchAppUpdates();

