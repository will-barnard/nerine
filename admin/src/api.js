// Thin fetch wrapper. Errors carry the HTTP status and the server's message so
// views can show something a person can act on.

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

async function request(method, path, { body, headers = {}, raw = false } = {}) {
  const init = { method, credentials: 'same-origin', headers: { ...headers } };
  if (body !== undefined) {
    if (typeof body === 'string' || body instanceof Blob) init.body = body;
    else {
      init.body = JSON.stringify(body);
      init.headers['Content-Type'] = 'application/json';
    }
  }
  let res;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(0, "Can't reach the server — check the connection and try again");
  }
  if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized();
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, body) => request('POST', p, { body }),
  put: (p, body) => request('PUT', p, { body }),
  patch: (p, body) => request('PATCH', p, { body }),
  del: (p) => request('DELETE', p),
  uploadCsv: (file) =>
    request('POST', `/imports?filename=${encodeURIComponent(file.name)}`, {
      body: file,
      headers: { 'Content-Type': 'text/csv' },
    }),
  // Photos go up as the raw request body and stream through to brew-bucket.
  uploadImage: (file) =>
    request('POST', `/media?filename=${encodeURIComponent(file.name)}`, {
      body: file,
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
    }),
};

// Downloads go through a plain link so the browser handles the attachment and
// the session cookie rides along.
export function downloadUrl(path) {
  return `/api${path}`;
}
