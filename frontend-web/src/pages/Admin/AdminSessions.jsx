import { useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import '../../styles/Admin/AdminSessions.css';

function deviceName(agent = '') {
  const browser = /Edg(?:e|A|iOS)?\//i.test(agent) ? 'Edge'
    : /OPR\/|Opera/i.test(agent) ? 'Opera'
    : /Chrome\/|CriOS\//i.test(agent) ? 'Chrome'
    : /Firefox\/|FxiOS\//i.test(agent) ? 'Firefox'
    : /Safari\//i.test(agent) ? 'Safari'
    : /curl\//i.test(agent) ? 'cURL' : 'Thiết bị khác';
  const os = /iPhone|iPad|iPod/i.test(agent) ? 'iOS'
    : /Android/i.test(agent) ? 'Android'
    : /Windows/i.test(agent) ? 'Windows'
    : /Mac OS X|Macintosh/i.test(agent) ? 'macOS'
    : /Linux/i.test(agent) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' · ');
}

function SessionDate({ value }) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return '—';
  return <time dateTime={date.toISOString()}><span>{date.toLocaleDateString('vi-VN')}</span><small>{date.toLocaleTimeString('vi-VN')}</small></time>;
}

export default function AdminSessions() {
  const requestRef = useRef(0);
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(true);
  const [pending, setPending] = useState('');

  async function load() {
    const id = ++requestRef.current;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.get('/admin/sessions', { params: { page, limit: 20, ...(search ? { search } : {}), ...(status ? { status } : {}) } });
      if (id !== requestRef.current) return;
      setRows(data.items || []);
      const last = Math.max(1, data.totalPages || 1);
      setPages(last);
      if (page > last) setPage(last);
    } catch (err) {
      if (id === requestRef.current) setError(err.response?.data?.message || 'Không thể tải phiên đăng nhập');
    } finally {
      if (id === requestRef.current) setBusy(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(searchInput.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);
  useEffect(() => { load(); return () => { requestRef.current++; }; }, [page, search, status]);

  async function revoke(id) {
    if (pending || !window.confirm('Thu hồi phiên đăng nhập này?')) return;
    setPending(id);
    setError('');
    setMessage('');
    try {
      const { data } = await api.post('/admin/sessions/' + id + '/revoke');
      setMessage(data.revoked ? 'Đã thu hồi phiên đăng nhập.' : 'Phiên này đã được thu hồi trước đó.');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể thu hồi phiên');
    } finally { setPending(''); }
  }

  return <section className="admin-page admin-page-sessions">
    <div><h1>Phiên đăng nhập</h1><p className="text-sm text-slate-500 mt-1">Giám sát và thu hồi phiên của tài khoản trên toàn hệ thống.</p></div>
    <div className="admin-user-filters">
      <input className="admin-search" aria-label="Tìm tên hoặc email" placeholder="Tìm tên hoặc email" value={searchInput} onChange={event => setSearchInput(event.target.value)}/>
      <select aria-label="Trạng thái phiên" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
        <option value="">Mọi trạng thái</option><option value="active">Đang hoạt động</option><option value="revoked">Đã thu hồi</option><option value="expired">Hết hạn</option>
      </select>
      <button disabled={busy || !!pending} onClick={load}>Làm mới</button>
    </div>
    {error && <div className="admin-error" role="alert">{error}</div>}
    {message && <div className="admin-success" role="status">{message}</div>}
    <div className="admin-table-wrap">
      {busy ? <p className="admin-empty" role="status">Đang tải…</p> : rows.length ? <table role="table" aria-label="Danh sách phiên đăng nhập">
        <colgroup><col style={{width:'21%'}}/><col style={{width:'23%'}}/><col style={{width:'12%'}}/><col style={{width:'12%'}}/><col style={{width:'12%'}}/><col style={{width:'11%'}}/><col style={{width:'9%'}}/></colgroup>
        <thead role="rowgroup"><tr role="row">{['Tài khoản','Thiết bị','IP','Tạo lúc','Hết hạn','Trạng thái','Thao tác'].map(label => <th key={label} role="columnheader" scope="col">{label}</th>)}</tr></thead>
        <tbody role="rowgroup">{rows.map(row => {
          const state = row.revokedAt ? 'revoked' : new Date(row.expiresAt) <= new Date() ? 'expired' : 'active';
          return <tr role="row" key={row.id}>
            <td role="cell" data-label="Tài khoản"><div>{row.user?.name && <strong className="session-account-name">{row.user.name}</strong>}<span>{row.user?.email || '—'}</span></div></td>
            <td role="cell" data-label="Thiết bị"><div>{row.userAgent ? <><strong>{deviceName(row.userAgent)}</strong><details className="session-device-details"><summary>Chi tiết thiết bị</summary><p>{row.userAgent}</p></details></> : 'Không rõ'}</div></td>
            <td role="cell" data-label="IP"><span className="session-ip">{row.ipAddress || '—'}</span></td>
            <td role="cell" data-label="Tạo lúc"><SessionDate value={row.createdAt}/></td>
            <td role="cell" data-label="Hết hạn"><SessionDate value={row.expiresAt}/></td>
            <td role="cell" data-label="Trạng thái"><span className={'session-badge session-' + state}>{state === 'revoked' ? 'Đã thu hồi' : state === 'expired' ? 'Hết hạn' : 'Đang hoạt động'}</span></td>
            <td role="cell" data-label="Thao tác"><button disabled={!!pending || state !== 'active'} onClick={() => revoke(row.id)}>{pending === row.id ? 'Đang thu hồi…' : 'Thu hồi'}</button></td>
          </tr>;
        })}</tbody>
      </table> : !error && <p className="admin-empty">Không có phiên phù hợp.</p>}
    </div>
    <footer className="admin-pager">Trang {page}/{pages}<div><button disabled={busy || !!pending || page <= 1} onClick={() => setPage(x => x - 1)}>Trước</button><button disabled={busy || !!pending || page >= pages} onClick={() => setPage(x => x + 1)}>Sau</button></div></footer>
  </section>;
}
