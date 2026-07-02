// 轻封装 fetch：自动带 Bearer token；401 时清登录态并跳转登录。
const TOKEN_KEY = 'ct_token';
const USER_KEY = 'ct_user';
const ROLE_KEY = 'ct_role';

export const auth = {
  get token() { return localStorage.getItem(TOKEN_KEY) || ''; },
  get user() { return localStorage.getItem(USER_KEY) || ''; },
  get role() { return localStorage.getItem(ROLE_KEY) || ''; },
  set(token: string, user: string, role: string) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, user);
    localStorage.setItem(ROLE_KEY, role);
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(ROLE_KEY);
  },
};

async function req(method: string, url: string, body?: any) {
  const headers: Record<string, string> = {};
  if (auth.token) headers['Authorization'] = `Bearer ${auth.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  if (res.status === 401 && !url.endsWith('/auth/login')) {
    auth.clear();
    if (location.pathname !== '/login') location.href = '/login';
  }
  return res;
}

export const api = {
  login: (username: string, password: string) => req('POST', '/api/auth/login', { username, password }),
  me: () => req('GET', '/api/auth/me'),
  logout: () => req('POST', '/api/auth/logout'),
  manifest: () => req('GET', '/api/manifest'),
  getLabel: (id: string) => req('GET', `/api/labels/${encodeURIComponent(id)}`),
  saveLabel: (id: string, payload: any) => req('POST', `/api/labels/${encodeURIComponent(id)}`, payload),
  deleteLabel: (id: string) => req('DELETE', `/api/labels/${encodeURIComponent(id)}`),
  adminOverview: () => req('GET', '/api/admin/overview'),
  adminUsers: () => req('GET', '/api/admin/users'),
  adminUserSet: (username: string, password: string | undefined, role: string) =>
    req('POST', '/api/admin/users', { username, password, role }),
  adminUserDel: (username: string) => req('DELETE', `/api/admin/users/${encodeURIComponent(username)}`),
};
