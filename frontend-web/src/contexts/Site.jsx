import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Wrench } from 'lucide-react';
import { api } from '../services/api';

const Site = createContext(null);
export const useSite = () => useContext(Site);
export function SiteProvider({ children }) {
  const [site, setSite] = useState(null);
  const [error, setError] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    try {
      const { data } = await api.get('/site');
      if (id === request.current) {
        setSite(data);
        setError(false);
      }
    } catch {
      if (id === request.current) setError(true);
    }
  }, []);
  useEffect(() => {
    refresh();
    const watch = ['online', 'focus', 'safespend:site'];
    watch.forEach((name) => window.addEventListener(name, refresh));
    const timer = setInterval(() => {
      if (!document.hidden && navigator.onLine) refresh();
    }, 30000);
    return () => {
      request.current++;
      clearInterval(timer);
      watch.forEach((name) => window.removeEventListener(name, refresh));
    };
  }, [refresh]);
  const enabled = (path) => !site?.disabledPages.includes(path.toLowerCase().replace(/\/+$/, ''));
  return <Site.Provider value={{ site, enabled, error, refresh }}>{children}</Site.Provider>;
}

export function Maintenance({ logout }) {
  const { site, refresh, error } = useSite();
  return (
    <main className="grid min-h-screen place-items-center bg-emerald-950 p-5">
      <section className="w-full max-w-lg rounded-3xl bg-white p-7 text-slate-900 shadow-xl">
        <div className="mb-5 flex items-center gap-3 font-bold text-emerald-800">
          <Wrench className="rounded-xl bg-emerald-100 p-2" size={42} /> SafeSpend
        </div>
        <h1 className="text-2xl font-bold">Hệ thống đang bảo trì</h1>
        <p className="mt-3 whitespace-pre-wrap break-words leading-7">{site.message}</p>
        {site.until && (
          <p className="mt-3 text-sm">
            Dự kiến mở lại lúc {new Date(site.until).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}{' '}
            (giờ Việt Nam).
          </p>
        )}
        {error && (
          <p className="mt-3 text-sm" role="alert">
            Chưa kết nối được máy chủ.
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          <button className="btn-primary" onClick={refresh}>
            Kiểm tra lại
          </button>
          <button className="btn-secondary" onClick={logout}>
            Đăng xuất
          </button>
        </div>
      </section>
    </main>
  );
}

export function Unavailable() {
  return (
    <section className="card space-y-4">
      <h1 className="text-xl font-bold">Chức năng đang tạm tắt</h1>
      <p className="text-sm">Bạn vẫn có thể sử dụng các mục khác trong SafeSpend.</p>
      <Link className="btn-primary inline-flex" to="/dashboard">
        Về tổng quan
      </Link>
    </section>
  );
}
