const defaultConfig = {
  url: 'https://lhikgptkprfbawfnxvdo.supabase.co',
  key: 'sb_publishable_Oyda03GschzktkUtZxv3xQ_qOOddVBY'
};

export function createApi({url, key} = defaultConfig, request = globalThis.fetch) {
  let session;
  let refresh;
  let revision = 0;
  const root = url.replace(/\/$/, '');

  function setSession(value) {
    revision++;
    session = value;
  }

  async function send(path, {token, headers, ...options} = {}) {
    const response = await request(root + path, {
      ...options, cache: 'no-store', credentials: 'omit',
      headers: {apikey: key, ...(token && {Authorization: 'Bearer ' + token}), ...headers}
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      const error = new Error(body.message || body.msg || body.error_description || 'Error de conexión');
      error.status = response.status;
      error.code = body.code;
      throw error;
    }
    return response;
  }

  async function auth(path, data, token) {
    const result = await send('/auth/v1/' + path, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data), token
    });
    return result.status === 204 ? null : result.json();
  }

  async function accessToken() {
    if (!session) throw Object.assign(new Error('Inicia sesión de nuevo.'), {status: 401});
    if (session.expires_at > Date.now() / 1000 + 30) return session.access_token;
    if (!refresh || refresh.revision !== revision) {
      const current = revision;
      const pending = auth('token?grant_type=refresh_token', {refresh_token: session.refresh_token})
        .then(next => {
          if (current !== revision) throw Object.assign(new Error('Sesión cerrada.'), {status: 401});
          session = next;
          return next.access_token;
        })
        .catch(error => {
          if (current === revision && [400, 401, 403].includes(error.status)) {
            setSession(undefined);
            error.status = 401;
          }
          throw error;
        })
        .finally(() => { if (refresh?.revision === current) refresh = undefined; });
      refresh = {revision: current, pending};
    }
    return refresh.pending;
  }

  async function authorized(path, options) {
    return send(path, {...options, token: await accessToken()});
  }

  function query(filters) {
    return new URLSearchParams(filters).toString();
  }

  async function list(table, filters = {}) {
    const rows = [];
    const size = 250;
    for (let offset = 0; ; offset += size) {
      const response = await authorized('/rest/v1/' + table + '?' + query({...filters, limit: size, offset}), {
        headers: {Prefer: 'count=exact'}
      });
      const page = await response.json();
      rows.push(...page);
      const total = Number(response.headers.get('content-range')?.split('/').at(-1));
      if (!page.length || (Number.isFinite(total) ? rows.length >= total : page.length < size)) return rows;
    }
  }

  async function save(table, row, id, createId, field = 'id') {
    const response = await authorized('/rest/v1/' + table + (id ? '?' + field + '=eq.' + id : createId ? '?on_conflict=id' : ''), {
      method: id ? 'PATCH' : 'POST', headers: {'Content-Type': 'application/json',
        Prefer: createId ? 'return=representation,resolution=ignore-duplicates' : 'return=representation'},
      body: JSON.stringify(createId ? {...row, id: createId} : row)
    });
    if ((await response.json()).length) return;
    if (createId && (await list(table, {select: 'id', id: 'eq.' + createId})).length) return;
    throw new Error('El registro ya no está disponible.');
  }

  async function remove(table, id) {
    const response = await authorized('/rest/v1/' + table + '?id=eq.' + id, {
      method: 'DELETE', headers: {Prefer: 'return=representation'}
    });
    if (!(await response.json()).length) throw new Error('El registro ya no está disponible.');
  }

  const receiptPath = path => path.split('/').map(encodeURIComponent).join('/');

  return {
    sendCode: email => auth('otp', {email, create_user: true}),
    async verify(email, token) {
      const next = await auth('verify', {email, token, type: 'email'});
      setSession(next);
      return next.user;
    },
    async logout() {
      const token = session?.access_token;
      setSession(undefined);
      if (token) await auth('logout?scope=local', {}, token);
    },
    isCurrent: id => session?.user?.id === id,
    list, save, remove,
    updateSettings: (id, values) => save('user_settings', values, id, undefined, 'user_id'),
    async rpc(name, values) {
      const response = await authorized('/rest/v1/rpc/' + name, {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(values)
      });
      return response.json();
    },
    async uploadReceipt(path, file) {
      const body = new FormData();
      body.append('cacheControl', '0');
      body.append('', file, 'receipt');
      await authorized('/storage/v1/object/receipts/' + receiptPath(path), {
        method: 'POST', body
      });
    },
    async downloadReceipt(path) {
      const result = await authorized('/storage/v1/object/authenticated/receipts/' + receiptPath(path));
      return result.blob();
    },
    async removeReceipt(path) {
      await authorized('/storage/v1/object/receipts', {
        method: 'DELETE', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({prefixes: [path]})
      });
    }
  };
}

