// Validation mirrors the request constraints in http-monitor.yaml.
export function credentials(form) {
  const username = form.elements.username.value;
  const password = form.elements.password.value;
  if (!/^[a-zA-Z0-9_]{3,32}$/.test(username)) throw new Error('نام کاربری باید ۳ تا ۳۲ نویسه از حروف انگلیسی، عدد یا زیرخط باشد.');
  const length = [...password].length;
  if (length < 8 || length > 64) throw new Error('گذرواژه باید ۸ تا ۶۴ نویسه داشته باشد.');
  return { username, password };
}

function integer(field, min, max, label) {
  const value = Number(field.value);
  if (field.value.trim() === '' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} باید عدد صحیح بین ${min} و ${max} باشد.`);
  }
  return value;
}

export function settings(form) {
  return {
    interval_seconds: integer(form.elements.interval_seconds, 30, 300, 'بازهٔ پایش'),
    failure_threshold: integer(form.elements.failure_threshold, 0, 100, 'آستانهٔ خطا')
  };
}

export function newURL(form) {
  const url = form.elements.url.value.trim();
  let parsed;
  try { parsed = new URL(url); } catch { /* handled below */ }
  if (!/^https?:\/\//.test(url) || /\s/.test(url) || [...url].length > 2048 || !parsed?.hostname || !form.elements.url.validity.valid) {
    throw new Error('آدرس معتبر با http:// یا https:// و حداکثر ۲۰۴۸ نویسه وارد کنید.');
  }
  return { url, ...settings(form) };
}

export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
