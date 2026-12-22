import { useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import '../../styles/Admin/AdminNotifications.css';

const formatDate = (value) => value ? new Date(value).toLocaleString('vi-VN') : '—';

export default function AdminNotifications() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState([]);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const id = ++requestId.current;
    let active = true;
    setLoading(true);
    setError('');
    api.get('/admin/notifications', { params: { page, limit: 10, ...(search ? { search } : {}) } })
      .then(({ data }) => {
        if (active && id === requestId.current) {
          setRows(data.items || []);
          setPages(data.totalPages || 1);
        }
      })
      .catch((err) => {
        if (active && id === requestId.current) setError(err.response?.data?.message || 'Không thể tải lịch sử thông báo.');
      })
      .finally(() => {
        if (active && id === requestId.current) setLoading(false);
      });
    return () => { active = false; };
  }, [page, search]);

  async function send(event) {
    event.preventDefault();
    if (busy) return;
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) {
      setError('Vui lòng nhập tiêu đề và nội dung thông báo.');
      return;
    }
    if (!window.confirm('Gửi thông báo tới toàn bộ người dùng đang hoạt động?')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await api.post('/admin/notifications', { title: cleanTitle, body: cleanBody });
      setMessage('Đã gửi thông báo tới ' + response.data.recipients + ' người dùng đang hoạt động.');
      setTitle('');
      setBody('');
      setPage(1);
      setSearch('');
      setSearchInput('');
      // Refresh history separately: a failed refresh must not report a successful
      // broadcast as failed after the server has already accepted it.
      try {
        const refreshed = await api.get('/admin/notifications', { params: { page: 1, limit: 10 } });
        setRows(refreshed.data.items || []);
        setPages(refreshed.data.totalPages || 1);
      } catch {
        setError('Thông báo đã gửi thành công nhưng không thể tải lại lịch sử. Vui lòng bấm Làm mới.');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Gửi thông báo thất bại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-page admin-page-notifications">
      <header className="admin-page-head">
        <div><small>SAFESPEND / ADMIN</small><h1>Thông báo</h1><p>Gửi thông báo toàn hệ thống và theo dõi số người nhận, đã đọc và chưa đọc.</p></div>
      </header>
      <form className="admin-panel admin-form admin-notification-form" onSubmit={send}>
        <label>Tiêu đề
          <input required maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Nhập tiêu đề thông báo" />
          <small>{title.length}/180</small>
        </label>
        <label>Nội dung
          <textarea required maxLength={1000} rows={4} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Nhập nội dung thông báo" />
          <small>{body.length}/1000</small>
        </label>
        <button type="submit" disabled={busy || !title.trim() || !body.trim()}>{busy ? 'Đang gửi...' : 'Gửi thông báo toàn hệ thống'}</button>
        {message && <p className="admin-success" role="status">{message}</p>}
        {error && <p className="admin-error" role="alert">{error}</p>}
      </form>
      <article className="admin-panel">
        <div className="admin-notification-history-head"><h2>Lịch sử thông báo</h2><button type="button" onClick={() => { setPage(1); setSearch(searchInput.trim()); }} disabled={loading}>{loading ? 'Đang tải...' : 'Làm mới'}</button></div>
        <input className="admin-search" aria-label="Tìm thông báo" placeholder="Tìm tiêu đề hoặc nội dung" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
        <div className="admin-table-wrap">
          {loading ? <p role="status">Đang tải lịch sử...</p> : rows.length ? (
            <table><thead><tr><th>Thời gian</th><th>Tiêu đề</th><th>Nội dung</th><th>Người nhận</th><th>Đã đọc</th><th>Chưa đọc</th></tr></thead>
              <tbody>{rows.map((row) => <tr key={row.id}><td>{formatDate(row.createdAt)}</td><td>{row.title}</td><td>{row.body}</td><td>{row.recipients}</td><td>{row.read}</td><td>{row.unread}</td></tr>)}</tbody>
            </table>
          ) : <p className="admin-empty">Chưa có thông báo phù hợp.</p>}
        </div>
        <footer className="admin-pager"><span>Trang {page}/{pages}</span><div>
          <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Trước</button>
          <button type="button" disabled={page >= pages || loading} onClick={() => setPage((value) => value + 1)}>Sau</button>
        </div></footer>
      </article>
    </section>
  );
}
