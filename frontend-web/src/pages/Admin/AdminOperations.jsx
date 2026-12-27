import { useEffect, useRef, useState } from 'react';
import { Activity, RefreshCw, Save, Wrench } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../services/api';
import { useSite } from '../../contexts/Site';
import Support from '../Support';
import '../../styles/Admin/AdminOperations.css';

export function AdminSupport() {
  return (
    <div className="admin-team">
      <Support managing />
    </div>
  );
}

const errorText = (err) => err.response?.data?.message || 'Không tải được dữ liệu. Hãy thử lại.';
const shortDate = (date) => date.slice(8) + '/' + date.slice(5, 7);
const format = (n) => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

export function AdminActivity() {
  const [days, setDays] = useState(30);
  const [refresh, reload] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    setData(null);
    api
      .get('/admin/activity', { params: { days } })
      .then(({ data }) => {
        if (active) setData(data);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [days, refresh]);
  const series = data?.series || [];
  const today = series.at(-1)?.users;
  const yesterday = series.at(-2)?.users;
  const average = series.reduce((sum, r) => sum + r.users, 0) / days;
  return (
    <section className="admin-page admin-ops">
      <header className="admin-page-head">
        <div>
          <small>SAFESPEND / THỐNG KÊ</small>
          <h1>Hoạt động hằng ngày</h1>
          <p>Theo giờ Việt Nam, gồm cả tài khoản nhân viên và quản trị.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Khoảng thời gian"
            className="rounded-lg border bg-white px-3 py-2 text-sm text-slate-900"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {[7, 14, 30, 90].map((n) => (
              <option key={n} value={n}>
                {n} ngày
              </option>
            ))}
          </select>
          <button onClick={() => reload((n) => n + 1)} className="flex items-center gap-2">
            <RefreshCw size={15} /> Làm mới
          </button>
        </div>
      </header>
      {error ? (
        <p role="alert" className="admin-error">
          {error}
        </p>
      ) : !data ? (
        <p role="status">Đang tải…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 2xl:grid-cols-4">
            {[
              ['Hôm nay', today],
              ['Hôm qua', yesterday],
              ['Trung bình mỗi ngày', average],
              ['Tài khoản trong ' + days + ' ngày', data.unique]
            ].map(([label, value]) => (
              <article className="admin-stat-card" key={label}>
                <small>{label}</small>
                <strong>{format(value)}</strong>
              </article>
            ))}
          </div>
          <section className="admin-panel min-w-0">
            <h2 className="flex items-center gap-2 font-bold">
              <Activity className="text-emerald-700" size={19} /> Người dùng hoạt động
            </h2>
            <div className="mt-5 h-64 min-w-0 text-xs">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series} margin={{ top: 8, right: 12, left: -26, bottom: 0 }}>
                  <defs>
                    <linearGradient id="daily-activity" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0d9488" stopOpacity=".32" />
                      <stop offset="100%" stopColor="#0d9488" stopOpacity=".02" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} strokeDasharray="3 4" stroke="#dce7e4" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={shortDate}
                    minTickGap={15}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
                  <Tooltip labelFormatter={shortDate} formatter={(value) => [format(value), 'Tài khoản']} />
                  <Area
                    dataKey="users"
                    type="linear"
                    stroke="#047857"
                    fill="url(#daily-activity)"
                    strokeWidth={2.5}
                    dot={days <= 14}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              Mỗi tài khoản được tính một lần mỗi ngày khi sử dụng API sau đăng nhập. Tổng trong kỳ loại bỏ trùng
              lặp giữa các ngày. Các ngày trước khi tính năng được triển khai chưa có dữ liệu, hiển thị 0.
            </p>
          </section>
          <details className="admin-panel">
            <summary className="cursor-pointer text-sm font-semibold">Xem số liệu từng ngày</summary>
            <div className="admin-table-wrap mt-3 max-h-72">
              <table>
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Tài khoản hoạt động</th>
                  </tr>
                </thead>
                <tbody>
                  {[...series].reverse().map((r) => (
                    <tr key={r.date}>
                      <td>{r.date.split('-').reverse().join('/')}</td>
                      <td>{format(r.users)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

function localDateTime(date) {
  if (!date) return '';
  const d = new Date(date);
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function AdminControls() {
  const { refresh } = useSite();
  const [catalog, setCatalog] = useState([]);
  const [form, setForm] = useState(null);
  const [original, setOriginal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const request = useRef(0);
  const dirty = JSON.stringify(original) !== JSON.stringify(form);
  const patch = (values) => {
    setForm((f) => ({ ...f, ...values }));
    setMessage('');
  };
  const accept = ({ settings, catalog }) => {
    setCatalog(catalog);
    setForm(settings);
    setOriginal(settings);
  };
  async function load() {
    if (dirty && !confirm('Bỏ thay đổi chưa lưu và tải lại?')) return;
    const id = ++request.current;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const { data } = await api.get('/admin/controls');
      if (id === request.current) accept(data);
    } catch (err) {
      if (id === request.current) setError(errorText(err));
    } finally {
      if (id === request.current) setBusy(false);
    }
  }
  useEffect(() => {
    load();
    return () => {
      request.current++;
    };
  }, []);
  async function save(e) {
    e.preventDefault();
    if (busy || !dirty) return;
    const summary = [];
    if (form.maintenance !== original.maintenance)
      summary.push(form.maintenance ? 'Bật bảo trì và tạm ngừng truy cập của người dùng.' : 'Kết thúc bảo trì.');
    for (const item of catalog) {
      const off = form.disabled.includes(item.key);
      if (off !== original.disabled.includes(item.key)) summary.push((off ? 'Tắt ' : 'Bật ') + item.label + '.');
    }
    if (!confirm([...summary, 'Lưu cài đặt cho toàn hệ thống?'].join('\n'))) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const { data } = await api.put('/admin/controls', form);
      accept(data);
      setMessage('Đã lưu và ghi vào nhật ký quản trị.');
      await refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="admin-page admin-ops">
      <header className="admin-page-head">
        <div>
          <small>SAFESPEND / VẬN HÀNH</small>
          <h1>Điều khiển website</h1>
          <p>Thay đổi có hiệu lực khi lưu. Các trang đang mở sẽ tự cập nhật trong khoảng 30 giây.</p>
        </div>
        <button className="flex items-center gap-2" disabled={busy} onClick={load}>
          <RefreshCw size={14} /> Tải lại
        </button>
      </header>
      {!form &&
        (error ? (
          <p className="admin-error" role="alert">
            {error}
          </p>
        ) : (
          <p>Đang tải…</p>
        ))}
      {form && (
        <form className="grid min-w-0 gap-4" onSubmit={save}>
          <section className="admin-panel min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 font-bold">
                <Wrench size={18} /> Chế độ bảo trì
              </h2>
              <label className="ops-option">
                <span>{form.maintenance ? 'Đang bật' : 'Đang tắt'}</span>
                <input
                  role="switch"
                  aria-label="Chế độ bảo trì"
                  type="checkbox"
                  checked={form.maintenance}
                  disabled={busy}
                  onChange={(e) =>
                    patch({
                      maintenance: e.target.checked,
                      until: null,
                      message: form.message.trim() || original.message
                    })
                  }
                />
              </label>
            </div>
            <p className="text-sm leading-6 text-slate-500">
              Khi bảo trì, chỉ quản trị viên truy cập được các chức năng nghiệp vụ. Đăng nhập và quản trị vẫn hoạt
              động. Các lịch ghi sổ tự động vẫn chạy.
            </p>
            {form.maintenance && (
              <div className="space-y-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
                <label className="block">
                  Thông báo bảo trì
                  <textarea
                    required
                    maxLength={300}
                    className="input mt-2"
                    rows={3}
                    disabled={busy}
                    value={form.message}
                    onChange={(e) => patch({ message: e.target.value })}
                  />
                </label>
                <label className="block">
                  Tự mở lại theo giờ thiết bị (không bắt buộc)
                  <input
                    className="input mt-2"
                    type="datetime-local"
                    disabled={busy}
                    value={localDateTime(form.until)}
                    onChange={(e) =>
                      patch({ until: e.target.value ? new Date(e.target.value).toISOString() : null })
                    }
                  />
                </label>
                {!form.until && <p>Website sẽ bảo trì đến khi quản trị viên tắt chế độ này.</p>}
              </div>
            )}
          </section>
          <section className="admin-panel space-y-4">
            <div className="flex flex-wrap justify-between gap-2">
              <h2 className="font-bold">Chức năng website</h2>
              <span className="text-sm text-emerald-700">
                {catalog.length - form.disabled.length}/{catalog.length} đang bật
              </span>
            </div>
            <p className="text-sm leading-6 text-slate-500">
              Tắt một mục sẽ ẩn trang và chặn API tương ứng trên các thiết bị dùng chung máy chủ. Tắt quản lý ví
              hoặc danh mục vẫn cho phép chọn các mục đã có khi ghi giao dịch. Khi tắt Giao dịch, các bản nháp
              ngoại tuyến sẽ chờ đồng bộ.
            </p>
            <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
              {catalog.map((item) => {
                const off = form.disabled.includes(item.key);
                return (
                  <label key={item.key} className="ops-option rounded-xl border p-3">
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={item.label}
                      checked={!off}
                      disabled={busy}
                      onChange={() =>
                        patch({
                          disabled: off
                            ? form.disabled.filter((k) => k !== item.key)
                            : [...form.disabled, item.key]
                        })
                      }
                    />
                  </label>
                );
              })}
            </div>
          </section>
          <footer className="admin-panel sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-3 shadow-lg">
            {error ? (
              <p role="alert" className="admin-error">
                {error}
              </p>
            ) : (
              <span role="status" className="text-sm">
                {message || (dirty ? 'Có thay đổi chưa lưu' : 'Đã đồng bộ cài đặt')}
              </span>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !dirty}
                onClick={() => {
                  setForm(original);
                  setMessage('');
                  setError('');
                }}
              >
                Hoàn tác
              </button>
              <button type="submit" className="ops-save" disabled={busy || !dirty}>
                <Save size={15} /> Lưu cài đặt
              </button>
            </div>
          </footer>
        </form>
      )}
    </section>
  );
}
