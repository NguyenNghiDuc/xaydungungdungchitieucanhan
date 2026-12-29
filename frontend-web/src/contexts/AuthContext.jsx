import { startAuthentication } from '@simplewebauthn/browser';
import { ColdCapture } from '../pages/Offline';
import { snapshot } from '../services/offline';
import { createContext, useContext, useEffect, useState } from 'react';
import { api, endSession, hasSession, refreshSession, startSession } from '../services/api';
import { applyTheme, readCachedTheme } from '../utils/theme';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [restoreFailed, setRestoreFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    const expire = () => setUser(null);
    window.addEventListener('safespend:session-expired', expire);
    if (hasSession()) {
      refreshSession()
        .then(account => { if (mounted) setUser(account); })
        .catch(() => { if (mounted && hasSession()) setRestoreFailed(true); })
        .finally(() => { if (mounted) setLoading(false); });
    } else setLoading(false);
    return () => {
      mounted = false;
      window.removeEventListener('safespend:session-expired', expire);
    };
  }, []);

  useEffect(() => {
    if (!user?.emailVerifiedAt) return;
    let active = true;
    api.get('/settings').then(({ data }) => {
      if (active) applyTheme(data.theme || 'light');
    }).catch(() => { if (active) applyTheme(readCachedTheme()); });
    return () => { active = false; };
  }, [user?.id, user?.emailVerifiedAt]);

  const authenticate = async (url, payload) => {
    const { data } = await api.post(url, payload);
    if (!data.requiresTwoFactor) {
      startSession(data);
      setUser({ ...data.user, verificationSent: data.verificationSent });
    }
    return data;
  };
  const passkeyLogin = async () => {
    const {data} = await api.post('/auth/passkeys/options', {});
    const response = await startAuthentication({optionsJSON:data.options});
    return authenticate('/auth/passkeys/verify', {id:data.id,response});
  };
  const googleLogin = credential => authenticate('/auth/google', { credential });
  const login = (email, password) => authenticate('/auth/login', { email, password });
  const verifyTwoFactorLogin = (challengeToken, code) => authenticate('/auth/login/2fa/verify', { challengeToken, code });
  const register = ({ name, email, password }) => authenticate('/auth/register', { name, email, password });
  const logout = async () => {
    try { await api.post('/auth/logout'); }
    catch (error) {
      if (error.response?.status !== 401) {
        window.alert('Đã đăng xuất trên trình duyệt này. Chưa thể xác nhận thu hồi phiên trên máy chủ.');
      }
    } finally {
      try { const reg = await navigator.serviceWorker?.getRegistration('/'); const sub = await reg?.pushManager?.getSubscription(); await sub?.unsubscribe(); } catch {}
      endSession();
    }
  };
  const updateUser = updated => setUser(current => current && ({ ...current, ...updated }));

  if (restoreFailed && snapshot()) return <ColdCapture data={snapshot()} />;
  if (restoreFailed) return (
    <main className="mx-auto mt-20 max-w-md space-y-4 px-5 text-center">
      <p role="alert">Chưa thể kết nối để khôi phục phiên đăng nhập.</p>
      <button className="btn-primary" onClick={() => window.location.reload()}>Thử lại</button>
      <button className="btn-secondary ml-2" onClick={() => { endSession(); setRestoreFailed(false); }}>Đăng nhập lại</button>
    </main>
  );
  if (loading) return <div role="status" className="grid min-h-screen place-items-center">Đang tải...</div>;
  return <AuthContext.Provider value={{ user, loading, login, googleLogin, passkeyLogin, verifyTwoFactorLogin, register, logout, updateUser }}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
