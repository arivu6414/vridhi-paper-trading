const routes = [];

export function route(pattern, handler) {
  routes.push({ pattern, handler });
}

export function navigate(path) {
  const target = path.startsWith('#') ? path : `#${path.startsWith('/') ? path : '/' + path}`;
  if (window.location.hash === target) {
    resolveCurrentRoute();
  } else {
    window.location.hash = target;
  }
}

export function parseHash() {
  const raw = window.location.hash.replace(/^#/, '') || '/explore';
  const [pathPart, queryPart] = raw.split('?');
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const query = {};
  if (queryPart) {
    for (const [k, v] of new URLSearchParams(queryPart).entries()) {
      query[k] = v;
    }
  }
  return { path, query };
}

function matchPattern(pattern, pathname) {
  const patParts = pattern.split('/').filter(Boolean);
  const urlParts = pathname.split('/').filter(Boolean);
  if (patParts.length !== urlParts.length) return null;
  const params = {};
  for (let i = 0; i < patParts.length; i += 1) {
    if (patParts[i].startsWith(':')) {
      params[patParts[i].slice(1)] = decodeURIComponent(urlParts[i]);
    } else if (patParts[i] !== urlParts[i]) {
      return null;
    }
  }
  return params;
}

export function resolveCurrentRoute() {
  const { path, query } = parseHash();
  for (const r of routes) {
    const params = matchPattern(r.pattern, path);
    if (params) {
      r.handler({ path, params, query });
      return;
    }
  }
  const fallback = routes.find((r) => r.pattern === '/explore');
  if (fallback) fallback.handler({ path: '/explore', params: {}, query: {} });
}

export function startRouter() {
  window.addEventListener('hashchange', resolveCurrentRoute);
  resolveCurrentRoute();
}
