import { api, getBase, getGeneration, hasToken, setToken, setBase, onUnauthorized, StaleRequest } from './api.js';
import { credentials, settings, newURL, validDate } from './validation.js';

const $ = id => document.getElementById(id);
const statusNames = { up: 'در دسترس', down: 'خارج از دسترس', pending: 'در انتظار' };
let urls = [];
let listLoaded = false;
let editingId = null;
let listRun = 0;
let statsRun = 0;
let alertsRun = 0;

function message(id, text = '', kind = 'info') {
  const element = $(id);
  element.textContent = text;
  element.dataset.kind = kind;
  element.hidden = !text;
}
function error(id, err) { if (!(err instanceof StaleRequest)) message(id, err.message || 'خطای غیرمنتظره', 'error'); }
function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function utc(value) {
  if (!value) return 'هنوز بررسی نشده';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}
function buttonBusy(button, busy) {
  if (busy) { if (button.dataset.label === undefined) button.dataset.label = button.textContent; button.textContent = 'در حال دریافت…'; }
  else if (button.dataset.label !== undefined) { button.textContent = button.dataset.label; delete button.dataset.label; }
  button.disabled = busy;
}
function showAuth(tab = 'login') {
  for (const name of ['login', 'register']) {
    const active = name === tab;
    $(`${name}-form`).hidden = !active;
    $(`${name}-tab`).classList.toggle('active', active);
    $(`${name}-tab`).setAttribute('aria-pressed', String(active));
  }
}
function clearReports() {
  statsRun++; alertsRun++;
  $('stats-result').hidden = true;
  $('alerts-result').replaceChildren();
  message('stats-message'); message('alerts-message');
  buttonBusy($('stats-load'), false); buttonBusy($('alerts-load'), false);
  const disabled = !$('report-url').value;
  $('stats-load').disabled = disabled; $('alerts-load').disabled = disabled;
}
function showLogin(notice = '', kind = 'info') {
  listRun++;
  urls = []; listLoaded = false; editingId = null;
  $('dashboard').hidden = true; $('auth-view').hidden = false; $('logout').hidden = true;
  if ($('edit-dialog').open) $('edit-dialog').close();
  $('login-form').reset(); $('register-form').reset(); $('add-form').reset();
  for (const id of ['login-message','register-message','add-message','urls-message','edit-message']) message(id);
  $('mutation-result').hidden = true; $('mutation-result').replaceChildren();
  for (const id of ['login-form','register-form','add-form','edit-form']) buttonBusy($(id).querySelector('[type=submit]'), false);
  $('login-tab').disabled = false; $('register-tab').disabled = false;
  buttonBusy($('refresh-urls'), false);
  renderURLs(); clearReports(); showAuth();
  message('global-message', notice, kind);
}
function showDashboard() {
  $('auth-view').hidden = true; $('dashboard').hidden = false; $('logout').hidden = false;
  $('server-label').textContent = getBase(); message('global-message');
  $('stats-date').value = new Date().toISOString().slice(0, 10);
  loadURLs();
}
onUnauthorized(() => showLogin('نشست شما نامعتبر یا منقضی شده است. دوباره وارد شوید.', 'error'));
$('logout').addEventListener('click', () => { setToken(null); showLogin('از حساب خارج شدید.', 'success'); });
$('login-tab').addEventListener('click', () => showAuth('login'));
$('register-tab').addEventListener('click', () => showAuth('register'));

for (const name of ['login', 'register']) {
  const form = $(`${name}-form`);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    if (button.disabled) return;
    const started = getGeneration();
    try {
      const body = credentials(form);
      buttonBusy(button, true);
      $('login-tab').disabled = true; $('register-tab').disabled = true;
      message(`${name}-message`, 'در حال ارسال درخواست…', 'loading');
      if (name === 'login') {
        const data = await api.login(body);
        if (typeof data.access_token !== 'string' || !data.access_token || data.token_type !== 'Bearer') throw new Error('پاسخ ورود شامل توکن معتبر نیست.');
        setToken(data.access_token); form.reset(); showDashboard();
        buttonBusy(button, false); $('login-tab').disabled = false; $('register-tab').disabled = false;
      } else {
        const user = await api.register(body);
        message('register-message', `ثبت‌نام موفق: ${user.username} (شناسه: ${user.id}). اکنون می‌توانید وارد شوید.`, 'success');
        $('login-form').elements.username.value = user.username;
        form.reset();
      }
    } catch (err) { if (started === getGeneration()) error(`${name}-message`, err); }
    finally { if (started === getGeneration()) { buttonBusy(button, false); $('login-tab').disabled = false; $('register-tab').disabled = false; } }
  });
}

function statusBadge(status) {
  return node('span', `${statusNames[status] || 'نامشخص'} (${status})`, `status ${Object.hasOwn(statusNames, status) ? status : ''}`);
}
function appendCell(row, value) {
  const cell = node('td'); cell.append(value instanceof Node ? value : node('bdi', String(value))); row.append(cell);
}
function renderURLs() {
  const rows = $('url-rows'); rows.replaceChildren();
  $('table-wrap').hidden = !listLoaded || urls.length === 0;
  $('url-empty').hidden = !listLoaded || urls.length !== 0;
  $('url-empty').textContent = 'هنوز آدرسی ثبت نشده است. از فرم بالا استفاده کنید.';
  $('count-total').textContent = listLoaded ? urls.length : '—';
  for (const status of ['up', 'down', 'pending']) $('count-' + status).textContent = listLoaded ? urls.filter(u => u.status === status).length : '—';
  for (const item of urls) {
    const row = node('tr');
    appendCell(row, item.url); appendCell(row, statusBadge(item.status));
    appendCell(row, item.interval_seconds); appendCell(row, item.failure_threshold);
    appendCell(row, utc(item.last_checked_at));
    appendCell(row, item.last_status_code ?? (item.last_checked_at ? 'بدون کد HTTP' : '—'));
    appendCell(row, item.consecutive_failures);
    const edit = node('button', 'ویرایش', 'button secondary small'); edit.type = 'button'; edit.setAttribute('aria-label', `ویرایش ${item.url}`);
    edit.addEventListener('click', () => openEdit(item)); appendCell(row, edit); rows.append(row);
  }
  const select = $('report-url'); const previous = select.value;
  select.replaceChildren(new Option('یک آدرس انتخاب کنید', ''));
  for (const item of urls) select.add(new Option(`${item.url} (#${item.id})`, String(item.id)));
  select.disabled = urls.length === 0;
  if (urls.some(item => String(item.id) === previous)) select.value = previous;
  else if (urls.length) select.value = String(urls[0].id);
  if (select.value !== previous || !select.value) {
    clearReports();
    if (select.value) loadAlerts();
  }
}
async function loadURLs() {
  const run = ++listRun;
  buttonBusy($('refresh-urls'), true); message('urls-message', 'در حال دریافت فهرست آدرس‌ها…', 'loading');
  try {
    const data = await api.list();
    if (run !== listRun) return;
    if (!Array.isArray(data)) throw new Error('ساختار فهرست دریافتی معتبر نیست.');
    urls = data; listLoaded = true; renderURLs();
    message('urls-message');
  } catch (err) { if (run === listRun) error('urls-message', err); }
  finally { if (run === listRun) buttonBusy($('refresh-urls'), false); }
}
$('refresh-urls').addEventListener('click', loadURLs);

// Show the mutation response separately: a stateless mock may return an unchanged GET list.
function showMutation(title, item) {
  const result = $('mutation-result');
  const dl = node('dl');
  const fields = [['شناسه', item.id], ['آدرس', item.url], ['وضعیت', `${statusNames[item.status] || item.status} (${item.status})`], ['بازه (ثانیه)', item.interval_seconds], ['آستانه', item.failure_threshold], ['آخرین بررسی', utc(item.last_checked_at)], ['کد HTTP', item.last_status_code ?? '—'], ['خطاهای متوالی', item.consecutive_failures], ['زمان ثبت', utc(item.created_at)]];
  for (const [label, value] of fields) {
    const group = node('div'); const dd = node('dd'); dd.append(node('bdi', String(value))); group.append(node('dt', label), dd); dl.append(group);
  }
  result.replaceChildren(node('strong', title), dl, node('p', 'این اطلاعات پاسخ عملیات است؛ سرور شبیه‌سازی‌شده ممکن است تغییرات را در فهرست ذخیره نکند.', 'muted'));
  result.hidden = false;
}
$('add-form').addEventListener('submit', async event => {
  event.preventDefault(); const form = event.currentTarget; const button = form.querySelector('[type=submit]');
  if (button.disabled) return;
  const started = getGeneration();
  try {
    const body = newURL(form);
    if (listLoaded && urls.length >= 20) throw new Error('حداکثر ۲۰ آدرس برای هر کاربر مجاز است.');
    buttonBusy(button, true); message('add-message', 'در حال ثبت آدرس…', 'loading');
    const item = await api.create(body);
    showMutation('پاسخ ثبت موفق آدرس (HTTP 201)', item);
    message('add-message', `آدرس ثبت شد: ${item.url} (شناسه: ${item.id}، وضعیت: ${item.status})`, 'success');
    form.reset(); loadURLs();
  } catch (err) { if (started === getGeneration()) error('add-message', err); }
  finally { if (started === getGeneration()) buttonBusy(button, false); }
});
function openEdit(item) {
  editingId = item.id;
  const form = $('edit-form'); form.elements.url.value = item.url;
  form.elements.interval_seconds.value = item.interval_seconds; form.elements.failure_threshold.value = item.failure_threshold;
  message('edit-message'); $('edit-dialog').showModal();
}
$('edit-cancel').addEventListener('click', () => $('edit-dialog').close());
$('edit-dialog').addEventListener('cancel', event => { if ($('edit-form').querySelector('[type=submit]').disabled) event.preventDefault(); });
$('edit-form').addEventListener('submit', async event => {
  event.preventDefault(); const form = event.currentTarget; const button = form.querySelector('[type=submit]');
  if (button.disabled) return;
  const started = getGeneration();
  try {
    const body = settings(form); // URL is deliberately excluded from PATCH.
    buttonBusy(button, true); $('edit-cancel').disabled = true; message('edit-message', 'در حال ذخیرهٔ تنظیمات…', 'loading');
    const item = await api.update(editingId, body);
    $('edit-dialog').close(); showMutation('پاسخ ویرایش موفق (HTTP 200)', item); loadURLs();
  } catch (err) { if (started === getGeneration()) error('edit-message', err); }
  finally { if (started === getGeneration()) buttonBusy(button, false); $('edit-cancel').disabled = false; }
});

$('report-url').addEventListener('change', () => { clearReports(); if ($('report-url').value) loadAlerts(); });
$('stats-date').addEventListener('change', () => {
  statsRun++; $('stats-result').hidden = true; message('stats-message'); buttonBusy($('stats-load'), false); $('stats-load').disabled = !$('report-url').value;
});
$('stats-form').addEventListener('submit', async event => {
  event.preventDefault(); const id = $('report-url').value; const date = $('stats-date').value;
  if (!id || $('stats-load').disabled) return;
  if (!validDate(date)) { message('stats-message', 'تاریخ میلادی معتبر با قالب YYYY-MM-DD انتخاب کنید.', 'error'); return; }
  const run = ++statsRun;
  buttonBusy($('stats-load'), true); $('stats-result').hidden = true; message('stats-message', 'در حال دریافت آمار…', 'loading');
  try {
    const data = await api.statistics(id, date);
    if (run !== statsRun) return;
    $('stats-day').textContent = `تاریخ پاسخ سرور: ${data.date} (UTC) · شناسه: ${data.url_id}`;
    $('stats-total').textContent = data.total_checks; $('stats-success').textContent = data.successful_checks; $('stats-failed').textContent = data.failed_checks;
    const empty = data.total_checks === 0;
    $('stats-empty').hidden = !empty; $('stats-chart').hidden = empty; $('chart-legend').hidden = empty;
    if (!empty) {
      const success = data.successful_checks / data.total_checks * 100;
      const failed = data.failed_checks / data.total_checks * 100;
      $('success-bar').style.width = `${success}%`; $('failed-bar').style.width = `${failed}%`;
      $('success-percent').textContent = `${success.toFixed(1)}٪ موفق`; $('failed-percent').textContent = `${failed.toFixed(1)}٪ ناموفق`;
      $('stats-chart').setAttribute('aria-label', `${data.successful_checks} موفق و ${data.failed_checks} ناموفق`);
    }
    $('stats-result').hidden = false;
    message('stats-message', data.date !== date || String(data.url_id) !== id ? 'پاسخ نمونهٔ سرور با تاریخ یا شناسهٔ درخواستی متفاوت است؛ آمار پاسخ واقعی نمایش داده شده است.' : '');
  } catch (err) { if (run === statsRun) error('stats-message', err); }
  finally { if (run === statsRun) buttonBusy($('stats-load'), false); }
});
async function loadAlerts() {
  const id = $('report-url').value;
  if (!id) return;
  const run = ++alertsRun;
  buttonBusy($('alerts-load'), true); $('alerts-result').replaceChildren(); message('alerts-message', 'در حال دریافت هشدارها…', 'loading');
  try {
    const alerts = await api.alerts(id);
    if (run !== alertsRun) return;
    if (!Array.isArray(alerts)) throw new Error('ساختار هشدارهای دریافتی معتبر نیست.');
    const result = $('alerts-result');
    if (!alerts.length) result.append(node('p', 'برای این آدرس هشداری ثبت نشده است.', 'empty'));
    for (const alert of alerts) {
      const article = node('article', undefined, 'alert-item');
      const timestamp = node('p'); timestamp.append(node('bdi', utc(alert.created_at)));
      article.append(node('strong', `هشدار #${alert.id}`), timestamp, node('p', `تعداد خطاها: ${alert.failure_count} | آستانه در زمان هشدار: ${alert.failure_threshold}`)); result.append(article);
    }
    message('alerts-message', alerts.some(alert => String(alert.url_id) !== id) ? 'شناسهٔ پاسخ نمونه با شناسهٔ درخواستی متفاوت است.' : '');
  } catch (err) { if (run === alertsRun) error('alerts-message', err); }
  finally { if (run === alertsRun) buttonBusy($('alerts-load'), false); }
}
$('alerts-load').addEventListener('click', loadAlerts);

$('config-open').addEventListener('click', () => { $('config-form').elements.base.value = getBase(); message('config-message'); $('config-dialog').showModal(); });
$('config-cancel').addEventListener('click', () => $('config-dialog').close());
$('config-form').addEventListener('submit', event => {
  event.preventDefault(); const old = getBase();
  try {
    setBase(event.currentTarget.elements.base.value); $('config-dialog').close();
    if (old !== getBase()) showLogin('آدرس سرور ذخیره شد. برای اتصال به سرور جدید وارد شوید.', 'success');
    else message('global-message', 'آدرس سرور بدون تغییر است.', 'success');
  } catch { message('config-message', 'آدرس پایهٔ معتبر HTTP یا HTTPS بدون نام کاربری، query یا fragment وارد کنید.', 'error'); }
});
if (hasToken()) showDashboard(); else showAuth();
