import axios from 'axios';

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || 'http://localhost:4000/api' });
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
    refreshRequest ||= axios.post(`${api.defaults.baseURL}/auth/refresh`, { refreshToken });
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
