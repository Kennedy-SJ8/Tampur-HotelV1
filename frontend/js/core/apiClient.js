// DIP: Cliente HTTP centralizado con timeout, JWT Access/Refresh automático y manejo uniforme de 401/403.

const CFG = window.HOTEL_CONFIG || {};
export const API_BASE_URL = (CFG.reservas || 'https://tampur-monolito.onrender.com').replace(/\/+$/, '');
export const API_RESERVAS = (CFG.reservas || API_BASE_URL).replace(/\/+$/, '');
export const API_PAGOS = (CFG.pagos || API_BASE_URL).replace(/\/+$/, '');
export const API_BACKOFFICE = (CFG.backoffice || API_BASE_URL).replace(/\/+$/, '');
export const API_DECOLECTA_VERCEL = CFG.decolectaVercel || '/api/decolecta';
export const API_DECOLECTA_BACKEND = CFG.decolectaBackend || (API_RESERVAS + '/api/decolecta/consultar');

const TOKEN_KEY = 'tampur_admin_token';
const REFRESH_KEY = 'tampur_admin_refresh';
const PROFILE_KEY = 'tampur_admin_profile';

let onUnauthorizedCallback = null;
let refreshPromise = null;

export function setOnUnauthorized(cb) {
  onUnauthorizedCallback = cb;
}

export function getAdminToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function getAdminRefreshToken() {
  return sessionStorage.getItem(REFRESH_KEY);
}

export function getAdminProfile() {
  try {
    return JSON.parse(sessionStorage.getItem(PROFILE_KEY) || 'null');
  } catch (e) {
    return null;
  }
}

export function setAdminSession(authData) {
  if (authData && authData.token) {
    sessionStorage.setItem(TOKEN_KEY, authData.token);
    if (authData.refreshToken) sessionStorage.setItem(REFRESH_KEY, authData.refreshToken);
    sessionStorage.setItem(PROFILE_KEY, JSON.stringify({
      usuario: authData.usuario || 'admin',
      nombre: authData.nombre || authData.usuario || 'Administrador',
      rol: authData.rol || 'SUPERADMIN'
    }));
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(REFRESH_KEY);
    sessionStorage.removeItem(PROFILE_KEY);
  }
}

export function setAdminToken(token) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else setAdminSession(null);
}

export function getAdminHeaders(extra = {}) {
  const tk = getAdminToken();
  const h = { 'Content-Type': 'application/json', ...extra };
  if (tk) h.Authorization = 'Bearer ' + tk;
  return h;
}

export async function fetchWithTimeout(url, opts = {}, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function intentarRefreshJwt() {
  const rt = getAdminRefreshToken();
  if (!rt) return false;
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetchWithTimeout(API_BACKOFFICE + '/api/admin/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: rt })
        }, 12000);
        if (!res.ok) return false;
        const data = await res.json();
        if (data && data.token) {
          setAdminSession(data);
          return true;
        }
        return false;
      } catch (e) {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function fetchAdmin(url, opts = {}, _reintentado = false) {
  const res = await fetchWithTimeout(url, {
    ...opts,
    headers: getAdminHeaders(opts.headers || {})
  }, opts.timeoutMs || 25000);

  if (res.status === 401) {
    if (!_reintentado) {
      const renovado = await intentarRefreshJwt();
      if (renovado) {
        return fetchAdmin(url, opts, true);
      }
    }
    setAdminSession(null);
    if (typeof onUnauthorizedCallback === 'function') {
      onUnauthorizedCallback('Sesión expirada. Ingrese nuevamente.');
    }
    throw new Error('401');
  }
  return res;
}
