import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import '../../styles/Admin/AdminSystemSettings.css';

const formatDate = (value) => value ? new Date(value).toLocaleString('vi-VN') : '—';

export default function AdminSystemSettings() {
  const [items, setItems] = useState([]);
  const [history, setHistory] = useState([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historySearchInput, setHistorySearchInput] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState('expense');
  const [icon, setIcon] = useState('category');
  const [color, setColor] = useState('#10b981');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingId, setPendingId] = useState(null);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const historyRequest = useRef(0);

  const loadCategories = useCallback(async () => {
    setCategoriesLoading(true);
    try {
      const { data } = await api.get('/admin/default-categories');
      setItems(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Không tải được danh mục mặc định.');
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    const requestId = ++historyRequest.current;
    setHistoryLoading(true);
    try {
      const { data } = await api.get('/admin/settings/history', {
        params: { page: historyPage, limit: 15, ...(historySearch ? { search: historySearch } : {}) }
      });
      if (requestId === historyRequest.current) {
        setHistory(data.items || []);
        setHistoryTotalPages(data.totalPages || 1);
      }
    } catch (err) {
      if (requestId === historyRequest.current) setError(err.response?.data?.message || 'Không tải được lịch sử cấu hình.');
    } finally {
      if (requestId === historyRequest.current) setHistoryLoading(false);
    }
  }, [historyPage, historySearch]);

  useEffect(() => { loadCategories(); }, [loadCategories]);
  useEffect(() => { loadHistory(); return () => { historyRequest.current += 1; }; }, [loadHistory]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setHistoryPage(1);
      setHistorySearch(historySearchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [historySearchInput]);

  async function refresh() {
    setError('');
    await Promise.all([loadCategories(), loadHistory()]);
  }

  async function create(event) {
    event.preventDefault();
    if (busy || pendingId) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Tên danh mục không được để trống.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.post('/admin/default-categories', { name: cleanName, type, icon: icon.trim() || 'category', color });
      setName('');
      setMessage('Đã tạo danh mục mặc định.');
      await Promise.all([loadCategories(), loadHistory()]);
    } catch (err) {
      setError(err.response?.data?.message || 'Tạo danh mục thất bại.');
    } finally {
      setBusy(false);
    }
  }

  async function update(id, data) {
    if (busy || pendingId) return;
    if (!window.confirm('Xác nhận cập nhật danh mục?')) return;
    setPendingId(id);
    setError('');
    setMessage('');
    try {
      await api.put('/admin/default-categories/' + id, data);
      setMessage('Đã cập nhật danh mục.');
      await Promise.all([loadCategories(), loadHistory()]);
    } catch (err) {
      setError(err.response?.data?.message || 'Cập nhật danh mục thất bại.');
    } finally {
      setPendingId(null);
    }
  }

  const actionLabel = (action) => ({
    'category.default.create': 'Tạo danh mục mặc định',
    'category.default.update': 'Cập nhật danh mục mặc định',
    'category.default.deactivate': 'Tắt danh mục mặc định',
    'system.ai-model.update': 'Thay đổi mô hình AI'
  }[action] || action);

  return (
    <section className="admin-page admin-page-systemsettings">
      <header className="admin-page-head">
        <div><small>SAFESPEND / ADMIN</small><h1>Cài đặt hệ thống</h1><p>Quản lý danh mục mặc định và theo dõi các thay đổi cấu hình.</p></div>
        <button type="button" onClick={refresh} disabled={categoriesLoading || historyLoading || busy || Boolean(pendingId)}>{categoriesLoading || historyLoading ? 'Đang tải...' : 'Làm mới'}</button>
      </header>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {message && <p className="admin-success" role="status">{message}</p>}
      <article className="admin-panel">
        <h2>Danh mục mặc định</h2>
        <form className="admin-form admin-category-form" onSubmit={create}>
          <label>Tên<input required maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="Tên danh mục" /></label>
          <label>Loại<select value={type} onChange={event => setType(event.target.value)}><option value="expense">Chi tiêu</option><option value="income">Thu nhập</option></select></label>
          <label>Icon<input maxLength={40} value={icon} onChange={event => setIcon(event.target.value)} /></label>
          <label>Màu<input type="color" value={color} onChange={event => setColor(event.target.value)} /></label>
          <button type="submit" disabled={busy || Boolean(pendingId) || !name.trim()}>{busy ? 'Đang lưu...' : 'Thêm danh mục'}</button>
        </form>
        <div className="admin-table-wrap">
          {categoriesLoading ? <p role="status">Đang tải danh mục...</p> : items.length ? (
            <table><thead><tr><th>Tên</th><th>Loại</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
              <tbody>{items.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.type === 'income' ? 'Thu nhập' : 'Chi tiêu'}</td><td>{item.isActive ? 'Hoạt động' : 'Đã tắt'}</td><td><div className="admin-category-actions">
                <button type="button" disabled={busy || Boolean(pendingId)} onClick={() => { const next = window.prompt('Tên danh mục', item.name); if (next?.trim()) update(item.id, { name: next.trim() }); }}>Đổi tên</button>
                <button type="button" disabled={busy || Boolean(pendingId)} onClick={() => update(item.id, { isActive: !item.isActive })}>{pendingId === item.id ? 'Đang lưu...' : item.isActive ? 'Tắt' : 'Bật'}</button>
              </div></td></tr>)}</tbody>
            </table>
          ) : <p className="admin-empty">Chưa có danh mục.</p>}
        </div>
      </article>
      <article className="admin-panel">
        <div className="admin-settings-history-head"><div><h2>Lịch sử thay đổi cấu hình</h2><p>Ghi nhận thao tác trên danh mục mặc định và cấu hình AI.</p></div>
          <input aria-label="Tìm lịch sử" placeholder="Tìm thao tác, người thực hiện..." value={historySearchInput} onChange={event => setHistorySearchInput(event.target.value)} />
        </div>
        <div className="admin-table-wrap">
          {historyLoading ? <p role="status">Đang tải lịch sử...</p> : history.length ? (
            <table><thead><tr><th>Thời gian</th><th>Thao tác</th><th>Đối tượng</th><th>Người thực hiện</th><th>Chi tiết</th></tr></thead>
              <tbody>{history.map(log => <tr key={log.id}><td>{formatDate(log.createdAt)}</td><td>{actionLabel(log.action)}</td><td>{log.targetType || '—'} / {log.targetId || '—'}</td><td>{log.actor?.name || log.actor?.email || 'Hệ thống'}</td><td><code>{JSON.stringify(log.metadata || {})}</code></td></tr>)}</tbody>
            </table>
          ) : <p className="admin-empty">Chưa có lịch sử thay đổi phù hợp.</p>}
        </div>
        <div className="admin-pagination"><button type="button" disabled={historyPage <= 1 || historyLoading} onClick={() => setHistoryPage(value => value - 1)}>Trước</button><span>Trang {historyPage}/{historyTotalPages}</span><button type="button" disabled={historyPage >= historyTotalPages || historyLoading} onClick={() => setHistoryPage(value => value + 1)}>Sau</button></div>
      </article>
    </section>
  );
}
