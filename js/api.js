// All HTTP communication is centralized here. No sample data lives in the UI.
export const DEFAULT_BASE = 'http://localhost:4010';
const BASE_KEY = 'http-monitor.base';
const TOKEN_KEY = 'http-monitor.session';

export function normalizeBase(value) {
  const url = new URL(value.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('آدرس پایه باید یک URL معتبر HTTP یا HTTPS، بدون نام کاربری، query یا fragment باشد.');
  }
  return url.href.replace(/\/+$/, '');
}

let base = DEFAULT_BASE;
try { base = normalizeBase(localStorage.getItem(BASE_KEY) || DEFAULT_BASE); } catch { /* use default */ }
let token = null;
try {
  const saved = JSON.parse(sessionStorage.getItem(TOKEN_KEY));
  if (saved?.base === base && typeof saved.token === 'string' && saved.token) token = saved.token;
} catch { /* invalid or unavailable storage */ }
let generation = 0;
let unauthorizedHandler = () => {};

export const getBase = () => base;
export const hasToken = () => Boolean(token);
export const getGeneration = () => generation;
export const onUnauthorized = handler => { unauthorizedHandler = handler; };
export function setToken(value) {
  token = value;
  generation++;
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ base, token }));
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch { /* memory-only session if browser storage is unavailable */ }
}
export function setBase(value) {
  const next = normalizeBase(value);
  if (next !== base) { setToken(null); base = next; }
  try { localStorage.setItem(BASE_KEY, base); } catch { /* memory-only setting */ }
}

export class ApiError extends Error {
  constructor(message, status = 0, code = '') {
    super(message); this.name = 'ApiError'; this.status = status; this.code = code;
  }
}
export class StaleRequest extends Error {}

async function request(path, { method = 'GET', body, auth = true } = {}) {
  const started = generation;
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    if (!token) throw new ApiError('ابتدا وارد حساب شوید.', 401);
    headers.Authorization = `Bearer ${token}`;
  }
  let response;
  try {
    response = await fetch(`${base}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch {
    if (started !== generation) throw new StaleRequest();
    throw new ApiError('ارتباط با سرور برقرار نشد. آدرس سرور، اجرای Mock Server و تنظیمات CORS را بررسی کنید.');
  }
  if (started !== generation) throw new StaleRequest();
  if (auth && response.status === 401) {
    setToken(null);
    unauthorizedHandler();
    throw new StaleRequest();
  }
  let data;
  try { data = await response.json(); } catch { data = null; }
  if (started !== generation) throw new StaleRequest();
  if (!response.ok) {
    const code = data?.code || '';
    const messages = {
      400: 'درخواست نامعتبر است. مقادیر واردشده را بررسی کنید.',
      401: 'نام کاربری یا گذرواژه نادرست است.',
      404: 'آدرس مورد نظر پیدا نشد یا متعلق به شما نیست.',
      409: path === '/users' ? 'این نام کاربری قبلاً ثبت شده است.' : 'حداکثر ۲۰ آدرس برای هر کاربر مجاز است.',
      415: 'نوع محتوای درخواست مورد پذیرش سرور نیست.',
      500: 'خطای داخلی سرور. دوباره تلاش کنید.'
    };
    const message = code === 'url_limit_reached' ? 'حداکثر ۲۰ آدرس برای هر کاربر مجاز است.' : messages[response.status] || 'درخواست ناموفق بود.';
    throw new ApiError(`${message} (HTTP ${response.status})${data?.message ? ` — ${data.message}` : ''}`, response.status, code);
  }
  if (data === null) throw new ApiError('پاسخ JSON معتبر از سرور دریافت نشد.', response.status);
  return data;
}

export const api = {
  register: body => request('/users', { method: 'POST', body, auth: false }),
  login: body => request('/login', { method: 'POST', body, auth: false }),
  list: () => request('/urls'),
  create: body => request('/urls', { method: 'POST', body }),
  update: (id, body) => request(`/urls/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  statistics: (id, date) => request(`/urls/${encodeURIComponent(id)}/statistics?${new URLSearchParams({ date })}`),
  alerts: id => request(`/urls/${encodeURIComponent(id)}/alerts`)
};
