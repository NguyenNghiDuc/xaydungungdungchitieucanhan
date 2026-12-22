import { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import '../../styles/Admin/AdminSystemSettings.css';

const formatDate = (value) => value ? new Date(value).toLocaleString('vi-VN') : '—';

export default function AdminSystemSettings() {
  const [items, setItems] = useState([]);
  const [history, setHistory] = useState([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historySearch, setHistorySearch] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState('expense');
  const [icon, setIcon] = useState('category');
  const [color, setColor] = useState('#10b981');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const loadCategories = useCallback(async () => {
    try {
      const { data } = await api.get('/admin/default-categories');
      setItems(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Không tải được danh mục');
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const { data } = await api.get('/admin/settings/history', {
        params: { page: historyPage, limit: 15, search: historySearch || undefined }
      });
      setHistory(data.items || []);
      setHistoryTotalPages(data.totalPages || 1);
    } catch (err) {
      setError(err.response?.data?.message || 'Không tải được lịch sử cấu hình');
    }
  }, [historyPage, historySearch]);

  useEffect(() => { loadCategories(); }, [loadCategories]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  async function create(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.post('/admin/default-categories', { name, type, icon, color });
      setName('');
      setMessage('Đã tạo danh mục mặc định.');
      await Promise.all([loadCategories(), loadHistory()]);
    } catch (err) {
      setError(err.response?.data?.message || 'Tạo danh mục thất bại');
    } finally {
      setBusy(false);
    }
  }

  async function update(id, data) {
    if (!window.confirm('Xác nhận cập nhật danh mục?')) return;
    try {
      await api.put('/admin/default-categories/' + id, data);
      setMessage('Đã cập nhật danh mục.');
      await Promise.all([loadCategories(), loadHistory()]);
    } catch (err) {
      setError(err.response?.data?.message || 'Cập nhật thất bại');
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
        <button onClick={() => Promise.all([loadCategories(), loadHistory()])}>Làm mới</button>
      </header>
      {error && <p className="admin-error">{error}</p>}
      {message && <p className="admin-success">{message}</p>}
      <article className="admin-panel">
        <h2>Danh mục mặc định</h2>
        <form className="admin-form admin-category-form" onSubmit={create}>
          <label>Tên<input required maxLength="80" value={name} onChange={e => setName(e.target.value)} /></label>
          <label>Loại<select value={type} onChange={e => setType(e.target.value)}><option value="expense">Chi tiêu</option><option value="income">Thu nhập</option></select></label>
          <label>Icon<input maxLength="40" value={icon} onChange={e => setIcon(e.target.value)} /></label>
          <label>Màu<input type="color" value={color} onChange={e => setColor(e.target.value)} /></label>
          <button disabled={busy}>{busy ? 'Đang lưu...' : 'Thêm danh mục'}</button>
        </form>
        <div className="admin-table-wrap"><table><thead><tr><th>Tên</th><th>Loại</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>{items.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.type}</td><td>{item.isActive ? 'Hoạt động' : 'Đã tắt'}</td><td><button onClick={() => { const next = window.prompt('Tên danh mục', item.name); if (next?.trim()) update(item.id, { name: next.trim() }); }}>Đổi tên</button>{' '}<button onClick={() => update(item.id, { isActive: !item.isActive })}>{item.isActive ? 'Tắt' : 'Bật'}</button></td></tr>)}</tbody>
        </table>{!items.length && <p className="admin-empty">Chưa có danh mục.</p>}</div>
      </article>
      <article className="admin-panel">
        <div className="admin-page-head"><div><h2>Lịch sử thay đổi cấu hình</h2><p>Ghi nhận thao tác trên danh mục mặc định và cấu hình AI.</p></div>
          <input aria-label="Tìm lịch sử" placeholder="Tìm thao tác, người thực hiện..." value={historySearch} onChange={e => { setHistorySearch(e.target.value); setHistoryPage(1); }} /></div>
        <div className="admin-table-wrap"><table><thead><tr><th>Thời gian</th><th>Thao tác</th><th>Đối tượng</th><th>Người thực hiện</th><th>Chi tiết</th></tr></thead>
          <tbody>{history.map(log => <tr key={log.id}><td>{formatDate(log.createdAt)}</td><td>{actionLabel(log.action)}</td><td>{log.targetType || '—'} / {log.targetId || '—'}</td><td>{log.actor?.name || log.actor?.email || 'Hệ thống'}</td><td><code>{JSON.stringify(log.metadata || {})}</code></td></tr>)}</tbody>
        </table>{!history.length && <p className="admin-empty">Chưa có lịch sử thay đổi phù hợp.</p>}</div>
        <div className="admin-pagination"><button disabled={historyPage <= 1} onClick={() => setHistoryPage(p => p - 1)}>Trước</button><span>Trang {historyPage}/{historyTotalPages}</span><button disabled={historyPage >= historyTotalPages} onClick={() => setHistoryPage(p => p + 1)}>Sau</button></div>
      </article>
    </section>
  );
}
