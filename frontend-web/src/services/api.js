import axios from 'axios';

const config = {
  baseURL: import.meta.env.VITE_API_URL?.trim().replace(/\/$/, '') || '/api',
  timeout: 15000,
  withCredentials: true,
  headers: { 'X-SafeSpend-Client': 'web' }
};

export const api = axios.create(config);
const sessionApi = axios.create(config);
// Retire the old persistent tokens. Only a non-secret change marker is shared
// across tabs. It cannot authenticate a request or restore a session by itself.
localStorage.removeItem('safespend_token');
localStorage.removeItem('safespend_refresh_token');
const marker = 'safespend_web_session';
let version = localStorage.getItem(marker);
let accessToken;
let refreshRequest;

export const hasSession = () => Boolean(version);
export function startSession(data) {
  accessToken = data.accessToken;
  version = String(Date.now());
  localStorage.setItem(marker, version);
}

export function endSession() {
  accessToken = undefined;
  if (version === localStorage.getItem(marker)) {
    localStorage.removeItem(marker);
    localStorage.removeItem('safespend:offline');
  }
  version = null;
  window.dispatchEvent(new Event('safespend:session-expired'));
}

window.addEventListener('storage', event => {
  if ((event.key === marker || event.key === null) && localStorage.getItem(marker) !== version) {
    // Clear the entire view when another tab changes accounts.
    accessToken = undefined;
    window.location.reload();
  }
});

export function refreshSession() {
  if (refreshRequest) return refreshRequest;
  const expected = version;
  const active = () => expected && version === expected && localStorage.getItem(marker) === expected;
  const refresh = async () => {
    if (!active()) throw new Error('Phiên đã thay đổi');
    const { data } = await sessionApi.post('/auth/refresh', {});
    if (!active()) throw new Error('Phiên đã thay đổi');
    accessToken = data.accessToken;
    return data.user;
  };
  // Serialize rotations across tabs, then share one request within this tab.
  const pending = navigator.locks ? navigator.locks.request('safespend-refresh', refresh) : refresh();
  refreshRequest = pending.catch(error => {
    if (active() && error.response?.status === 401) endSession();
    throw error;
  }).finally(() => { refreshRequest = null; });
  return refreshRequest;
}

api.interceptors.request.use(request => {
  if (accessToken) {
    request.headers.Authorization = `Bearer ${accessToken}`;
    request.sessionVersion = version;
  }
  return request;
});

api.interceptors.response.use(response => response, async error => {
  if (['MAINTENANCE', 'FEATURE_DISABLED'].includes(error.response?.data?.code)) {
    window.dispatchEvent(new Event('safespend:site'));
  }
  const original = error.config;
  if (error.response?.status !== 401 || !original?.sessionVersion || original._retried ||
      original.sessionVersion !== version || version !== localStorage.getItem(marker)) {
    throw error;
  }
  original._retried = true;
  // A concurrent 401 may arrive after another request already renewed the JWT.
  if (original.headers.Authorization === `Bearer ${accessToken}`) await refreshSession();
  if (!accessToken || original.sessionVersion !== version) throw error;
  return api(original);
});
