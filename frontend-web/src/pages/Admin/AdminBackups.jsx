import { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';

const formatDate = (value) => value ? new Date(value).toLocaleString('vi-VN') : '—';
const formatSize = (bytes) => bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

export default function AdminBackups() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/backups');
      setItems(data.items || []);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Không tải được danh sách bản sao lưu.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function createBackup() {
    if (creating) return;
    setCreating(true);
    setError('');
    setMessage('');
    try {
      const { data } = await api.post('/admin/backups', {}, { timeout: 120000 });
      setMessage(`Đã tạo bản sao lưu ${data.name} (${formatSize(data.sizeBytes)}).`);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Tạo bản sao lưu thất bại.');
    } finally {
      setCreating(false);
    }
  }

  async function download(name) {
    setError('');
    try {
      const { data } = await api.get(`/admin/backups/${encodeURIComponent(name)}/download`, { responseType: 'blob', timeout: 120000 });
      const url = URL.createObjectURL(data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.message || 'Không tải được bản sao lưu.');
    }
  }

  return (
    <section className="admin-page">
      <header className="admin-page-head">
        <div><small>SAFESPEND / ADMIN</small><h1>Sao lưu dữ liệu</h1><p>Tạo và tải bản dump MySQL để lưu trữ an toàn ngoài máy chủ.</p></div>
        <div className="admin-category-actions">
          <button type="button" onClick={load} disabled={loading || creating}>Làm mới</button>
          <button type="button" onClick={createBackup} disabled={creating || loading}>{creating ? 'Đang sao lưu...' : 'Tạo bản sao lưu'}</button>
        </div>
      </header>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {message && <p className="admin-success" role="status">{message}</p>}
      <article className="admin-panel">
        <h2>Bản sao lưu MySQL</h2>
        <p>File SQL được tạo bằng mysqldump với transaction nhất quán. Chỉ quản trị viên mới có thể tạo và tải file.</p>
        <p><strong>Lưu ý:</strong> Hãy tải file về nơi lưu trữ riêng. Các file trên máy chủ không thay thế cho bản sao lưu ngoại vi. Chức năng khôi phục chưa được bật trong giao diện để tránh ghi đè dữ liệu ngoài ý muốn.</p>
        <div className="admin-table-wrap">
          {loading ? <p role="status">Đang tải danh sách...</p> : items.length ? (
            <table><thead><tr><th>Tên file</th><th>Ngày tạo</th><th>Dung lượng</th><th>Thao tác</th></tr></thead>
              <tbody>{items.map(item => <tr key={item.name}><td><code>{item.name}</code></td><td>{formatDate(item.createdAt)}</td><td>{formatSize(item.sizeBytes)}</td><td><button type="button" onClick={() => download(item.name)}>Tải xuống</button></td></tr>)}</tbody>
            </table>
          ) : <p className="admin-empty">Chưa có bản sao lưu nào.</p>}
        </div>
      </article>
    </section>
  );
}
