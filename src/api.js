export class ApiError extends Error {
  constructor(message, status, code, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
  } catch (error) {
    throw new ApiError(
      'Cannot connect to the Keerthi Motors API. Keep the npm terminal open and use the exact Local URL shown there.',
      0,
      'API_UNREACHABLE',
      { cause: error.message }
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json().catch(() => ({})) : {};
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('km-auth-required'));
    const fallback = response.status === 404
      ? 'Login API not found. Close older Keerthi Motors servers, restart with npm run dev, and open the exact Local URL shown in that terminal.'
      : response.status >= 500
        ? 'The API server could not complete this request. Check the npm terminal for the server error.'
        : `Request failed (${response.status})`;
    throw new ApiError(data.error || fallback, response.status, data.code || 'HTTP_ERROR', data);
  }
  if (!contentType.includes('application/json')) {
    throw new ApiError(
      'The application reached the wrong server. Restart with npm run dev and use the exact Local URL shown in the terminal.',
      response.status,
      'INVALID_API_RESPONSE',
      {}
    );
  }
  return data;
}

export const lkr = value => `Rs. ${Number(value || 0).toLocaleString('en-LK', { maximumFractionDigits: 0 })}`;
export const dateLabel = value => new Date(`${value}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
