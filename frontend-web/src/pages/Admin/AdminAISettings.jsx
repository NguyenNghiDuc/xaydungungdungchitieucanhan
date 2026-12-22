import { useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import '../../styles/Admin/AdminAISettings.css';

export default function AdminAISettings() {
  const [settings, setSettings] = useState(null);
  const [model, setModel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const requestId = useRef(0);

  async function load() {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/admin/settings');
      if (id === requestId.current) {
        setSettings(data);
        setModel(data.aiModel || '');
      }
    } catch (err) {
      if (id === requestId.current) setError(err.response?.data?.message || 'Không thể tải cấu hình AI.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    load();
    return () => { requestId.current += 1; };
  }, []);

  async function save(event) {
    event.preventDefault();
    if (saving || !settings?.aiModelEditable) return;
    const cleanModel = model.trim();
    if (!cleanModel) {
      setError('Tên model không được để trống.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await api.put('/admin/settings', { aiModel: cleanModel });
      setModel(data.aiModel || cleanModel);
      setSuccess('Đã lưu model AI. Backend sẽ sử dụng cấu hình mới ở lần gọi tiếp theo.');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể lưu cấu hình AI.');
    } finally {
      setSaving(false);
    }
  }

  const sourceLabel = { environment: 'Biến môi trường', database: 'Cơ sở dữ liệu', unconfigured: 'Chưa cấu hình' };

  return (
    <section className="admin-page admin-page-aisettings">
      <header className="admin-page-head">
        <div><small>SAFESPEND / ADMIN</small><h1>Cấu hình AI</h1><p>Quản lý tên model Ollama. URL kết nối vẫn do môi trường triển khai kiểm soát.</p></div>
        <button type="button" onClick={load} disabled={loading || saving}>{loading ? 'Đang tải...' : 'Làm mới'}</button>
      </header>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {success && <p className="admin-success" role="status">{success}</p>}
      {loading && !settings ? <article className="admin-panel" role="status">Đang tải cấu hình AI...</article> : settings && (
        <article className="admin-panel admin-ai-settings-panel">
          <div className="admin-ai-settings-summary">
            <div><span>Model hiện tại</span><strong>{settings.aiModel || 'Chưa cấu hình'}</strong></div>
            <div><span>Nguồn cấu hình</span><strong>{sourceLabel[settings.aiModelSource] || 'Không rõ'}</strong></div>
            <div><span>Ollama URL</span><strong className="admin-ai-url">{settings.aiUrl || 'Không được cung cấp'}</strong></div>
          </div>
          <form className="admin-form admin-ai-settings-form" onSubmit={save}>
            <label>Model Ollama
              <input value={model} onChange={event => { setModel(event.target.value); setSuccess(''); }} maxLength={100} required disabled={!settings.aiModelEditable || saving} placeholder="qwen2.5:0.5b" />
              <small>{model.length}/100 ký tự</small>
            </label>
            <button type="submit" disabled={!settings.aiModelEditable || saving || !model.trim()}>{saving ? 'Đang lưu...' : 'Lưu model'}</button>
          </form>
          {!settings.aiModelEditable && <div className="admin-notice">Model đang được quản lý bởi biến môi trường OLLAMA_MODEL. Hãy đổi biến môi trường tại nơi triển khai; giao diện không thể ghi đè cấu hình này.</div>}
          <div className="admin-notice">Trang này chỉ cập nhật tên model. Kiểm tra inference trực tiếp và xem log model chưa có API riêng; trạng thái AI có thể kiểm tra tại trang Trợ lý AI.</div>
        </article>
      )}
    </section>
  );
}
