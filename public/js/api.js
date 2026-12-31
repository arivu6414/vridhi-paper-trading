const BASE = '/api/v1';

async function request(method, path, body = null, headers = {}) {
  const opts = {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  };
  if (body !== null && method !== 'GET' && method !== 'HEAD') {
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${path}`, opts);
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (_e) {
    throw new Error(`Invalid server response (${res.status})`);
  }
  if (!res.ok || (json && json.ok === false)) {
    const err = new Error(json?.error?.message || `HTTP ${res.status}`);
    err.code = json?.error?.code || 'REQUEST_FAILED';
    err.status = res.status;
    throw err;
  }
  return json ? json.data : null;
}

export const api = {
  get: (path, headers) => request('GET', path, null, headers),
  post: (path, body = {}, headers) => request('POST', path, body, headers),
  patch: (path, body = {}, headers) => request('PATCH', path, body, headers),
  del: (path, headers) => request('DELETE', path, null, headers),
  raw: async (method, path, body = null, headers = {}) => {
    const t0 = performance.now();
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
    };
    if (body !== null && method !== 'GET' && method !== 'HEAD') {
      opts.body = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const res = await fetch(path.startsWith('/') ? path : `${BASE}/${path}`, opts);
    const latencyMs = Math.round(performance.now() - t0);
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_e) { json = text; }
    return { status: res.status, ok: res.ok, latencyMs, data: json };
  },
};
