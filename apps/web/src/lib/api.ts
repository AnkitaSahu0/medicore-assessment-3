export function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL;
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1') {
      return '/api/v1';
    }
  }
  return 'http://localhost:4000/api/v1';
}

const API_BASE = getApiBase();

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token;
  if (typeof window !== 'undefined') {
    if (token) {
      sessionStorage.setItem('medicore_access_token', token);
    } else {
      sessionStorage.removeItem('medicore_access_token');
    }
  }
}

export function getAccessToken(): string | null {
  if (inMemoryAccessToken) return inMemoryAccessToken;
  if (typeof window !== 'undefined') {
    const stored = sessionStorage.getItem('medicore_access_token');
    inMemoryAccessToken = stored;
    return stored;
  }
  return null;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth, headers, ...rest } = options;
  const token = !skipAuth ? getAccessToken() : null;

  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });

  // Attempt transparent refresh once if access token expired
  if (res.status === 401 && !skipAuth && path !== '/auth/refresh' && path !== '/auth/login') {
    const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
    });
    if (refreshRes.ok) {
      const refreshData = await refreshRes.json();
      const newToken = refreshData?.data?.accessToken;
      if (newToken) {
        setAccessToken(newToken);
        const retryRes = await fetch(`${API_BASE}${path}`, {
          ...rest,
          credentials: 'include',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${newToken}`,
            ...headers,
          },
        });
        const retryJson = await retryRes.json().catch(() => ({}));
        if (!retryRes.ok) {
          throw new ApiClientError(
            retryRes.status,
            retryJson?.error?.code ?? 'REQUEST_FAILED',
            retryJson?.error?.message ?? 'Request failed',
            retryJson?.error?.details
          );
        }
        return retryJson;
      }
    }
  }

  const contentType = res.headers.get('content-type') ?? '';
  const body = contentType.includes('json') ? await res.json().catch(() => ({})) : await res.text();

  if (!res.ok) {
    const errObj = typeof body === 'object' && body !== null ? (body as any).error : undefined;
    throw new ApiClientError(
      res.status,
      errObj?.code ?? 'API_ERROR',
      errObj?.message ?? `Request failed with status ${res.status}`,
      errObj?.details
    );
  }

  return body as T;
}
