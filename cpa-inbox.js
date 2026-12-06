import {button, dialog, el, empty, field, form, heading, muted, row, section, select} from './screens.js';

const topics = {spending: 'Ayuda con mis gastos', debt: 'Ayuda con mis deudas', other: 'Otra consulta', support: 'Ayuda con la app'};
const statusText = {waiting_advisor: 'Por contestar · CPA', waiting_client: 'Esperando al cliente', resolved: 'Resuelta'};
const filters = [['all', 'Todas'], ['waiting_advisor', 'Por contestar'], ['waiting_client', 'Esperando al cliente'], ['resolved', 'Resueltas']];
const dates = new Intl.DateTimeFormat('es-PR', {dateStyle: 'medium', timeStyle: 'short'});
const messageBox = () => el('textarea', {name: 'body', required: true, maxlength: 2500, rows: 4});

function newConsultation(ctx, support, open) {
  const advisors = ctx.advisors.filter(item => item.is_active && item.user_id !== ctx.user.id);
  if (!advisors.length) return;
  const id = crypto.randomUUID();
  const request = crypto.randomUUID();
  const granted = new Set(ctx.grants.filter(item => item.client_id === ctx.user.id && !item.revoked_at &&
    (!item.expires_at || Date.parse(item.expires_at) > Date.now())).map(item => item.advisor_id));
  const defaults = advisors.filter(item => granted.has(item.user_id));
  const defaultAdvisor = (advisors.length === 1 ? advisors[0] : defaults.length === 1 ? defaults[0] : null)?.user_id || '';
  const choose = select('topic', Object.entries(topics).filter(([key]) => key !== 'support'), 'spending');
  const body = messageBox();
  const hint = muted('');
  const outstanding = ctx.debts.reduce((sum, debt) => sum + Math.max(0, Math.round(Number(debt.balance) * 100)), 0);
  const addTotal = outstanding > 0 ? button('Añadir total de mis deudas al mensaje', () => {
    if (!body.value.includes('Total pendiente de mis deudas')) {
      const summary = 'Total pendiente de mis deudas: ' + ctx.money(outstanding / 100) + '.';
      if (body.value.length + summary.length + 2 > body.maxLength) {
        ctx.message('Acorta el mensaje antes de añadir el total.');
        return;
      }
      body.value += (body.value.trim() ? '\n\n' : '') + summary;
    }
    body.focus();
  }, {class: 'quiet', hidden: true}) : null;
  function suggest() {
    hint.textContent = support ? 'Describe qué pasó y en qué pantalla. Evita incluir contraseñas o códigos de acceso.'
      : choose.value === 'debt' ? 'Cuéntale qué te preocupa más o cuál deuda te gustaría atender primero.'
        : choose.value === 'spending' ? 'Cuéntale en qué gasto necesitas ayuda y qué te gustaría cambiar.'
          : 'Escribe tu pregunta y qué ayuda necesitas.';
    if (addTotal) addTotal.hidden = support || choose.value !== 'debt';
  }
  choose.addEventListener('change', suggest);
  suggest();
  dialog(support ? 'Ayuda con la app' : 'Escribir a mi CPA', close => form([
    field(support ? 'Quién recibirá tu solicitud' : 'Tu CPA', select('advisor',
      [['', 'Seleccionar'], ...advisors.map(item => [item.user_id, item.professional_name])], defaultAdvisor, true)),
    !support ? field('Tema', choose) : null,
    hint, field('Tu mensaje', body), addTotal,
    muted('El CPA recibirá el texto que revises aquí. Las autorizaciones para consultar tus datos se manejan desde Acceso CPA.')
  ], 'Enviar consulta', async values => {
    await ctx.api.rpc('md365_cpa_start', {p_thread: id, p_request: request, p_advisor: values.advisor,
      p_topic: support ? 'support' : values.topic, p_body: values.body});
    close();
    ctx.message('Consulta enviada.');
    await open(id);
  }, ctx.report));
}

export function cpaInbox(ctx) {
  const content = el('div', {class: 'flow'});
  const allowedAdvisors = ctx.advisors.some(item => item.is_active && item.user_id !== ctx.user.id);
  let selectedFilter = 'all';
  let requestNumber = 0;

  function problem(error, retry) {
    if (error.status === 401) { ctx.report(error); return; }
    content.replaceChildren(empty('No pudimos cargar las consultas.'), button('Reintentar', retry, {class: 'quiet'}));
  }

  async function showThread(thread) {
    const request = ++requestNumber;
    content.replaceChildren(muted('Cargando mensajes…'));
    try {
      const messages = await ctx.api.list('cpa_messages', {
        select: 'id,author_id,body,created_at', thread_id: 'eq.' + thread.id, order: 'id.asc'
      });
      if (!content.isConnected || request !== requestNumber) return;
      const last = messages.at(-1)?.id;
      const replyId = crypto.randomUUID();
      content.replaceChildren(section(topics[thread.topic], [
        button('Volver a las consultas', () => { void load(); }, {class: 'quiet'}),
        muted(thread.other_name + ' · ' + statusText[thread.status]),
        el('ol', {class: 'cpa-messages'}, messages.map(item => {
          const mine = item.author_id === ctx.user.id;
          return el('li', {class: mine ? 'cpa-mine' : ''}, [
            el('small', {}, (mine ? 'Tú' : thread.other_name) + ' · ' + dates.format(new Date(item.created_at))),
            el('p', {}, item.body)
          ]);
        })),
        thread.status === 'resolved' ? muted('Consulta cerrada.')
          : form([field('Tu respuesta', messageBox())], 'Enviar respuesta', async values => {
            await ctx.api.rpc('md365_cpa_reply', {p_thread: thread.id, p_request: replyId, p_body: values.body});
            ctx.message('Respuesta enviada.');
            await load(thread.id);
          }, ctx.report),
        last && thread.status !== 'resolved' ? button('Marcar como resuelta', async event => {
          const control = event.currentTarget;
          control.disabled = true;
          try {
            await ctx.api.rpc('md365_cpa_resolve', {p_thread: thread.id, p_through: last});
            await load(thread.id);
          } catch (error) {
            ctx.report(error);
          } finally { control.disabled = false; }
        }, {class: 'quiet'}) : null,
        button('Actualizar mensajes', () => { void load(thread.id); }, {class: 'quiet'})
      ]));
      if (last && messages.at(-1).author_id !== ctx.user.id) {
        void ctx.api.rpc('md365_cpa_seen', {p_thread: thread.id, p_through: last})
          .then(ctx.refreshInboxBadge).catch(() => {});
      }
    } catch (error) {
      if (content.isConnected && request === requestNumber) problem(error, () => { void load(thread.id); });
    }
  }

  function showList(threads) {
    const visible = threads.filter(thread => selectedFilter === 'all' || selectedFilter === thread.status);
    content.replaceChildren(section('Tus consultas', [
      ctx.advisorActive ? el('div', {class: 'subnav', role: 'group', 'aria-label': 'Filtrar consultas'}, filters.map(([id, label]) =>
        button(label, () => {
          selectedFilter = id;
          showList(threads);
          content.querySelector('[aria-pressed="true"]')?.focus();
        }, {'aria-pressed': String(id === selectedFilter)}))) : null,
      visible.length ? el('ul', {class: 'rows'}, visible.map(thread => row(
        topics[thread.topic] + (thread.unread ? ' · Sin leer' : ''),
        thread.other_name + ' · ' + statusText[thread.status] + ' · ' + dates.format(new Date(thread.updated_at)),
        null, [button('Abrir consulta', () => { void showThread(thread); }, {class: 'quiet'})]
      ))) : empty(selectedFilter === 'all' ? 'Todavía no hay consultas.' : 'No hay consultas en esta lista.')
    ]));
  }

  async function load(id) {
    const request = ++requestNumber;
    content.replaceChildren(muted('Cargando consultas…'));
    try {
      const threads = await ctx.api.rpc('md365_cpa_inbox', {});
      if (!content.isConnected || request !== requestNumber) return;
      void ctx.refreshInboxBadge();
      const thread = id === 'unread' ? threads.find(item => item.unread) : threads.find(item => item.id === id);
      if (thread) await showThread(thread);
      else showList(threads);
    } catch (error) {
      if (content.isConnected && request === requestNumber) problem(error, () => { void load(id); });
    }
  }

  const panel = el('div', {class: 'flow'}, [
    heading('Consultas CPA', 'Consulta tus mensajes y respuestas.', button('Volver a Acceso CPA', ctx.closeInbox, {class: 'quiet'})),
    el('div', {class: 'actions'}, [
      allowedAdvisors ? button('Escribir a mi CPA', () => newConsultation(ctx, false, load), {class: 'primary'}) : null,
      allowedAdvisors ? button('Ayuda con la app', () => newConsultation(ctx, true, load), {class: 'quiet'}) : null,
      button('Actualizar consultas', () => { void load(); }, {class: 'quiet'})
    ]),
    content
  ]);
  queueMicrotask(() => {
    if (content.isConnected) void load(ctx.inboxEntry === 'unread' ? 'unread' : undefined);
  });
  return panel;
}
