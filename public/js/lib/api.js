/**
 * عميل API. الجلسة كوكي HttpOnly يضعه الخادم: لا رمز في localStorage ولا في الرابط.
 * (الواجهة لا ترى الرمز أصلاً، فلا يمكن لـ XSS سرقته.)
 */
export class ApiError extends Error {
  constructor(message, { status = 0, code = '', retryAfter = 0, data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.data = data;
  }
}

export const isAbort = (err) => Boolean(err) && (err.name === 'AbortError' || err.code === 20);

/** أحداث عامة: unauthorized (انتهت الجلسة) و password-change (إلزام بتغيير كلمة المرور). */
export const bus = new EventTarget();

export async function request(path, { method = 'GET', body, signal, anonymous = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method, headers, signal, credentials: 'same-origin', cache: 'no-store',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (isAbort(err)) throw err;
    throw new ApiError('تعذّر الاتصال بالخادم. تحقق من الشبكة ثم أعد المحاولة.', { status: 0, code: 'NETWORK' });
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }

  if (!res.ok) {
    const code = (data && data.code) || '';
    const retryAfter = Number(res.headers.get('retry-after')) || 0;
    const message = (data && data.error) || (res.status >= 500 ? 'حدث خطأ في الخادم. حاول لاحقًا.' : `تعذّر تنفيذ الطلب (${res.status})`);
    if (res.status === 401 && !anonymous) bus.dispatchEvent(new Event('unauthorized'));
    if (res.status === 403 && code === 'PASSWORD_CHANGE_REQUIRED') bus.dispatchEvent(new Event('password-change'));
    throw new ApiError(message, { status: res.status, code, retryAfter, data });
  }
  return { data, headers: res.headers, status: res.status };
}

export async function api(path, options) {
  return (await request(path, options)).data;
}
