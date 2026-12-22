import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../services/api';
import { applyTheme, readCachedTheme } from '../utils/theme';

const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!localStorage.getItem('safespend_token')) { setLoading(false); return; }
    api.get('/auth/me').then(async ({ data }) => { setUser(data); try { const response = await api.get('/settings'); applyTheme(response.data.theme || 'light'); } catch { applyTheme(readCachedTheme()); } }).catch(() => {
      localStorage.removeItem('safespend_token');
      localStorage.removeItem('safespend_refresh_token');
    }).finally(() => setLoading(false));
    const expire = () => setUser(null);
    window.addEventListener('safespend:session-expired', expire);
    return () => window.removeEventListener('safespend:session-expired', expire);
  }, []);
  const saveSession = (data) => {
    localStorage.setItem('safespend_token', data.accessToken || data.token);
    localStorage.setItem('safespend_refresh_token', data.refreshToken);
    setUser(data.user);
    // The account-specific preference is loaded from the API after authentication.
  };
  const syncAccountTheme = async () => { try { const { data } = await api.get('/settings'); applyTheme(data.theme || 'light'); } catch { applyTheme(readCachedTheme()); } };
  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    if (data.requiresTwoFactor) return data;
    saveSession(data);
    void syncAccountTheme();
    return data;
  };
  const verifyTwoFactorLogin = async (challengeToken, code) => {
    const { data } = await api.post('/auth/login/2fa/verify', { challengeToken, code });
    saveSession(data);
    void syncAccountTheme();
    return data;
  };
  const register = async (payload) => {
    const { data } = await api.post('/auth/register', payload);
    saveSession(data);
    void syncAccountTheme();
  };
  const logout = async () => {
    try { await api.post('/auth/logout'); } finally {
      localStorage.removeItem('safespend_token');
      localStorage.removeItem('safespend_refresh_token');
      setUser(null);
    }
  };
  const updateUser = (updated) => setUser((current) => ({ ...current, ...updated }));
  return <AuthContext.Provider value={{ user, loading, login, verifyTwoFactorLogin, register, logout, updateUser }}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
