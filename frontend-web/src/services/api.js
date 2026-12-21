import axios from 'axios';

const getApiBaseUrl = () => {
  const configuredUrl = import.meta.env.VITE_API_URL?.trim();
  if (configuredUrl) return configuredUrl.replace(/\\/$/, '');

  // GitHub Codespaces forwards each port on a different hostname.
  // When the web app is opened on port 5173, call the forwarded API on port 4000.
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('.app.github.dev')) {
    return `${window.location.protocol}//${window.location.hostname.replace(/-5173\\.app\\.github\\.dev$/i, '-4000.app.github.dev')}/api`;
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
    localStorage.setItem('safespend_token', data.accessToken);
    localStorage.setItem('safespend_refresh_token', data.refreshToken);
    refreshRequest = null;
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
