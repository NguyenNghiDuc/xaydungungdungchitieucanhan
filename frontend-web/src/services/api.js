import axios from 'axios';

const getApiBaseUrl = () => {
  const configuredUrl = import.meta.env.VITE_API_URL?.trim();
  if (configuredUrl) return configuredUrl.endsWith('/') ? configuredUrl.slice(0, -1) : configuredUrl;

  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname;
    const webSuffix = '-5173.app.github.dev';
    if (hostname.endsWith(webSuffix)) {
      const apiHostname = hostname.slice(0, -webSuffix.length) + '-4000.app.github.dev';
      return `${window.location.protocol}//${apiHostname}/api`;
    }
  }

  return 'http://localhost:4000/api';
};

export const api = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 15000
});
let refreshRequest;
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('safespend_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use((response) => response, async (error) => {
  const original = error.config;
  const refreshToken = localStorage.getItem('safespend_refresh_token');
  if (error.response?.status !== 401 || !original || original._retried || original.url?.includes('/auth/refresh') || !refreshToken) {
    return Promise.reject(error);
  }
  original._retried = true;
  try {
    refreshRequest ||= axios.post(`${api.defaults.baseURL}/auth/refresh`, { refreshToken }, { timeout: 15000 });
    const { data } = await refreshRequest;
    refreshRequest = null;
    localStorage.setItem('safespend_token', data.accessToken);
    localStorage.setItem('safespend_refresh_token', data.refreshToken);
    original.headers.Authorization = `Bearer ${data.accessToken}`;
    return api(original);
  } catch (refreshError) {
    refreshRequest = null;
    localStorage.removeItem('safespend_token');
    localStorage.removeItem('safespend_refresh_token');
    window.dispatchEvent(new Event('safespend:session-expired'));
    return Promise.reject(refreshError);
  }
});
