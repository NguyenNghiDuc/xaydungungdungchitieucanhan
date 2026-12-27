import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import '../../styles/Admin/AdminDashboard.css';

function MiniBars({ items, keyName, label }) {
  const max = Math.max(1, ...items.map((item) => Number(item[keyName] || 0)));

  return (
    <div className="admin-chart-bars" role="img" aria-label={label}>
      {items.map((item) => (
        <div
          className="admin-chart-column"
          key={item.date}
          title={item.date + ': ' + Number(item[keyName] || 0).toLocaleString('vi-VN')}
        >
          <div className="admin-chart-track">
            <span style={{ height: Math.max(2, Number(item[keyName] || 0) / max * 100) + '%' }} />
          </div>
          <small>{item.date.slice(5)}</small>
        </div>
      ))}
    </div>
  );
}

export default function AdminDashboard() {
  const [dashboard, setDashboard] = useState(null);
  const [series, setSeries] = useState([]);
  const [days, setDays] = useState(30);
  const [error, setError] = useState('');
  const [seriesError, setSeriesError] = useState('');
  const [busy, setBusy] = useState(true);
  const requestId = useRef(0);

  async function load() {
    const currentRequestId = ++requestId.current;
    setBusy(true);
    setError('');
    setSeriesError('');

    const [dashboardResult, seriesResult] = await Promise.allSettled([
      api.get('/admin/dashboard'),
      api.get('/admin/dashboard/timeseries', { params: { days } })
    ]);

    if (currentRequestId !== requestId.current) return;

    if (dashboardResult.status === 'fulfilled') {
      setDashboard(dashboardResult.value.data);
    } else {
      setError(dashboardResult.reason?.response?.data?.message || 'Không thể tải dữ liệu tổng quan.');
    }

    if (seriesResult.status === 'fulfilled') {
      setSeries(seriesResult.value.data.items || []);
    } else {
      setSeries([]);
      setSeriesError(
        seriesResult.reason?.response?.data?.message ||
        'Không thể tải biểu đồ. Các số liệu tổng quan vẫn được hiển thị.'
      );
    }

    setBusy(false);
  }

  useEffect(() => {
    load();
    return () => { requestId.current += 1; };
  }, [days]);

  return (
    <section className="admin-page">
      <h1>Tổng quan</h1>
      <div className="flex flex-wrap gap-4 text-sm font-semibold text-emerald-700">
        <Link to="/admin/activity">Xem người dùng hoạt động theo ngày</Link>
        <Link to="/admin/controls">Quản lý chức năng và bảo trì</Link>
      </div>
      <button onClick={load} disabled={busy}>Làm mới</button>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {busy ? <p>Đang tải...</p> : dashboard && (
        <>
          <div className="admin-stat-grid">
            {[
              ['Người dùng', dashboard.users],
              ['Đang hoạt động', dashboard.activeUsers],
              ['Đã khóa', dashboard.lockedUsers],
              ['Quản trị viên', dashboard.admins],
              ['Giao dịch', dashboard.transactions]
            ].map(([label, value]) => (
              <article className="admin-stat-card" key={label}>
                <small>{label}</small>
                <strong>{value ?? '—'}</strong>
              </article>
            ))}
          </div>

          <article className="admin-panel">
            <header className="admin-page-head">
              <div>
                <h2>Hoạt động theo thời gian</h2>
                <p>Người dùng mới, giao dịch, thu nhập và chi tiêu.</p>
              </div>
              <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
                <option value="7">7 ngày</option>
                <option value="30">30 ngày</option>
                <option value="90">90 ngày</option>
                <option value="365">365 ngày</option>
              </select>
            </header>
            {seriesError && <p className="admin-error" role="status">{seriesError}</p>}
            <h3>Người dùng mới</h3>
            <MiniBars items={series} keyName="newUsers" label="Người dùng mới theo ngày" />
            <h3>Số giao dịch</h3>
            <MiniBars items={series} keyName="transactions" label="Số giao dịch theo ngày" />
            <h3>Thu nhập (VND)</h3>
            <MiniBars items={series} keyName="income" label="Thu nhập theo ngày" />
            <h3>Chi tiêu (VND)</h3>
            <MiniBars items={series} keyName="expense" label="Chi tiêu theo ngày" />
          </article>

          <div className="admin-panels">
            <article>
              <h2>Người dùng mới gần đây</h2>
              {dashboard.recentUsers?.map((item) => (
                <p key={item.id}>{item.name} · {item.email}</p>
              ))}
            </article>
            <article>
              <h2>Hoạt động quản trị</h2>
              {dashboard.recentActivity?.map((item) => (
                <p key={item.id}>{item.action} · {item.actor?.email || 'system'}</p>
              ))}
            </article>
          </div>
        </>
      )}
    </section>
  );
}
