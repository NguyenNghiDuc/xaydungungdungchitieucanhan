import { useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import '../../styles/Admin/AdminAuditLogs.css';

const formatDate = (value) => value ? new Date(value).toLocaleString('vi-VN') : '—';

export default function AdminAuditLogs() {
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [target, setTarget] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState({ action: '', actor: '', target: '', from: '', to: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  async function load(nextPage = page, filters = applied) {
    if (filters.from && filters.to && filters.from > filters.to) {
      setError('Ngày bắt đầu không được sau ngày kết thúc.');
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    const params = {
      page: nextPage,
      limit: 20,
      ...(filters.action ? { action: filters.action } : {}),
      ...(filters.actor ? { actor: filters.actor } : {}),
      ...(filters.target ? { targetType: filters.target } : {}),
      ...(filters.from ? { from: new Date(filters.from + 'T00:00:00').toISOString() } : {}),
      ...(filters.to ? { to: new Date(filters.to + 'T23:59:59.999').toISOString() } : {})
    };
    try {
      const { data } = await api.get('/admin/audit-logs', { params });
      if (id === requestId.current) {
        setRows(data.items || []);
        setPages(data.totalPages || 1);
      }
    } catch (err) {
      if (id === requestId.current) setError(err.response?.data?.message || 'Không thể tải nhật ký.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    load(1, { action: '', actor: '', target: '', from: '', to: '' });
    return () => { requestId.current += 1; };
  }, []);

  function applyFilters() {
    const next = {
      action: action.trim(),
      actor: actor.trim(),
      target: target.trim(),
      from,
      to
    };
    if (next.from && next.to && next.from > next.to) {
      setError('Ngày bắt đầu không được sau ngày kết thúc.');
      return;
    }
    setApplied(next);
    setPage(1);
    load(1, next);
  }

  function changePage(nextPage) {
    setPage(nextPage);
    load(nextPage);
  }

  function resetFilters() {
    setAction('');
    setActor('');
    setTarget('');
    setFrom('');
    setTo('');
    const empty = { action: '', actor: '', target: '', from: '', to: '' };
    setApplied(empty);
    setPage(1);
    load(1, empty);
  }

  return (
    <section className="admin-page admin-page-auditlogs">
      <header className="admin-page-head">
        <div>
          <small>SAFESPEND / ADMIN</small>
          <h1>Nhật ký quản trị</h1>
          <p>Theo dõi hành động, người thực hiện, đối tượng và thời gian.</p>
        </div>
        <button type="button" onClick={() => load()} disabled={loading}>
          {loading ? 'Đang tải...' : 'Làm mới'}
        </button>
      </header>
      <div className="admin-audit-filters">
        <input aria-label="Hành động" placeholder="Hành động" value={action} onChange={(event) => setAction(event.target.value)} />
        <input aria-label="Người thực hiện" placeholder="Email hoặc tên admin" value={actor} onChange={(event) => setActor(event.target.value)} />
        <input aria-label="Loại đối tượng" placeholder="Loại đối tượng" value={target} onChange={(event) => setTarget(event.target.value)} />
        <label>Từ ngày<input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
        <label>Đến ngày<input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label>
        <div className="admin-audit-actions">
          <button type="button" onClick={applyFilters} disabled={loading}>Lọc</button>
          <button type="button" onClick={resetFilters} disabled={loading}>Xóa lọc</button>
        </div>
      </div>
      {error && <p className="admin-error" role="alert">{error}</p>}
      <div className="admin-table-wrap">
        {loading ? <p role="status">Đang tải nhật ký...</p> : rows.length ? (
          <table>
            <thead><tr><th>Hành động</th><th>Người thực hiện</th><th>Đối tượng</th><th>ID</th><th>IP</th><th>Thời gian</th></tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.id}>
                <td>{row.action}</td>
                <td>{row.actor?.email || 'system'}</td>
                <td>{row.targetType || '—'}</td>
                <td>{row.targetId || '—'}</td>
                <td>{row.ipAddress || '—'}</td>
                <td>{formatDate(row.createdAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <p className="admin-empty">Không có nhật ký phù hợp.</p>}
      </div>
      <footer className="admin-pager">
        <span>Trang {page}/{pages}</span>
        <div>
          <button type="button" disabled={page <= 1 || loading} onClick={() => changePage(page - 1)}>Trước</button>
          <button type="button" disabled={page >= pages || loading} onClick={() => changePage(page + 1)}>Sau</button>
        </div>
      </footer>
    </section>
  );
}
