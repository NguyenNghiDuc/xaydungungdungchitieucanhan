import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import '../../styles/Admin/AdminMonitoring.css';

const bytes = (value) => value == null ? '—' : value >= 1073741824 ? (value / 1073741824).toFixed(2) + ' GB' : value >= 1048576 ? (value / 1048576).toFixed(1) + ' MB' : (value / 1024).toFixed(1) + ' KB';
const duration = (value) => value == null ? 'Chưa có mẫu' : value < 1000 ? value.toFixed(1) + ' ms' : (value / 1000).toFixed(2) + ' s';
const statusLabel = { healthy: 'Hoạt động', degraded: 'Có vấn đề', unavailable: 'Không khả dụng' };

function Service({ name, data }) {
  const status = data?.status || 'unavailable';
  return <article className="admin-panel admin-monitor-service">
    <div><h3>{name}</h3><span className={'admin-monitor-status is-' + status}>{statusLabel[status] || 'Không rõ'}</span></div>
    <p>{data?.message || data?.state || 'Đã kiểm tra'}</p>
    {data?.latencyMs != null && <small>Phản hồi: {data.latencyMs} ms</small>}
    {data?.model && <small>Model: {data.model}</small>}
  </article>;
}

function Stat({ label, value }) {
  return <article className="admin-stat-card"><small>{label}</small><strong>{value ?? '—'}</strong></article>;
}

export default function AdminMonitoring() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const requestId = useRef(0);
  const mounted = useRef(false);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/admin/monitoring');
      if (mounted.current && id === requestId.current) {
        setData(response.data);
        setLastUpdated(new Date());
      }
    } catch (err) {
      if (mounted.current && id === requestId.current) setError(err.response?.data?.message || 'Không thể tải dữ liệu giám sát.');
    } finally {
      if (mounted.current && id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    load();
    const timer = setInterval(load, 15000);
    return () => {
      mounted.current = false;
      requestId.current += 1;
      clearInterval(timer);
    };
  }, [load]);

  const runtime = data?.runtime;
  const businessStats = [
    ['Tổng tài khoản', data?.users], ['Đang hoạt động', data?.activeUsers], ['Đã khóa', data?.lockedUsers],
    ['Phiên hợp lệ', data?.activeSessions], ['Phiên hết hạn', data?.expiredSessions], ['Giao dịch', data?.transactions],
    ['Ví', data?.wallets], ['Khoản nợ mở', data?.openDebts], ['Cảnh báo chờ xử lý', data?.pendingRiskAlerts]
  ];

  return <section className="admin-page admin-page-monitoring">
    <header className="admin-page-head">
      <div><small>SAFESPEND / ADMIN</small><h1>Giám sát hệ thống</h1><p>Tự cập nhật mỗi 15 giây · dữ liệu runtime lấy từ tiến trình backend.</p></div>
      <button type="button" onClick={load} disabled={loading}>{loading ? 'Đang tải…' : 'Làm mới'}</button>
    </header>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {data && <>
      <div className="admin-monitor-meta"><span>Cập nhật lần cuối: {lastUpdated?.toLocaleString('vi-VN') || new Date(data.generatedAt).toLocaleString('vi-VN')}</span><span>{loading ? 'Đang cập nhật…' : 'Tự động cập nhật mỗi 15 giây'}</span></div>
      <section className="admin-monitor-alerts">
        <h2>Cảnh báo tự động</h2>
        {data.alerts?.length ? data.alerts.map(alert => <article className={'admin-monitor-alert is-' + alert.severity} key={alert.code}><b>{alert.severity === 'critical' ? 'Nghiêm trọng' : 'Cảnh báo'}</b><span>{alert.message}</span></article>) : <p className="admin-monitor-clear">Không phát hiện ngưỡng bất thường tại thời điểm kiểm tra.</p>}
      </section>
      <h2>Sức khỏe dịch vụ</h2>
      <div className="admin-stat-grid"><Service name="Backend API" data={data.services?.api}/><Service name="MySQL" data={data.services?.database}/><Service name="Ollama AI" data={data.services?.ollama}/></div>
      <h2>Tài nguyên backend</h2>
      <div className="admin-stat-grid">
        <Stat label="Uptime" value={Math.floor((runtime?.uptimeSeconds || 0) / 86400) + ' ngày ' + Math.floor(((runtime?.uptimeSeconds || 0) % 86400) / 3600) + ' giờ'}/>
        <Stat label="CPU tiến trình" value={runtime?.cpu?.processPercent == null ? 'Đang lấy mẫu' : runtime.cpu.processPercent.toFixed(1) + '%'}/>
        <Stat label="RAM tiến trình (RSS)" value={bytes(runtime?.memory?.processRssBytes)}/>
        <Stat label="Heap đang dùng" value={bytes(runtime?.memory?.heapUsedBytes)}/>
        <Stat label="RAM hệ thống đã dùng" value={runtime?.memory?.systemUsedPercent == null ? '—' : runtime.memory.systemUsedPercent + '%'}/>
        <Stat label="Tải hệ thống (1/5/15 phút)" value={runtime?.cpu?.loadAverage?.map(value => value.toFixed(2)).join(' / ') || '—'}/>
      </div>
      <h2>Hiệu năng API · cửa sổ 5 phút</h2>
      <div className="admin-stat-grid">
        <Stat label="Tổng request" value={runtime?.api?.requests ?? 0}/>
        <Stat label="Lỗi HTTP 5xx" value={runtime?.api?.errors5xx ?? 0}/>
        <Stat label="Tỷ lệ lỗi 5xx" value={(runtime?.api?.errorRatePercent ?? 0) + '%'}/>
        <Stat label="Latency trung bình" value={duration(runtime?.api?.averageLatencyMs)}/>
        <Stat label="Latency p95" value={duration(runtime?.api?.p95LatencyMs)}/>
      </div>
      <h2>Số liệu nghiệp vụ</h2>
      <div className="admin-stat-grid">{businessStats.map(([label, value]) => <Stat key={label} label={label} value={value}/>)}</div>
      <article className="admin-panel admin-monitor-activity"><h2>Hoạt động quản trị gần đây</h2>
        {data.latestActivity?.length ? data.latestActivity.map(item => <p key={item.id}><strong>{item.action}</strong><span>{item.actor?.email || 'system'}</span><time>{new Date(item.createdAt).toLocaleString('vi-VN')}</time></p>) : <p>Chưa có hoạt động.</p>}
      </article>
      <p className="admin-monitor-note">CPU tiến trình được lấy mẫu mỗi 5 giây; request/latency là thống kê trong bộ nhớ và sẽ đặt lại khi backend khởi động lại. Chưa có lưu trữ metrics tập trung hoặc cảnh báo ngoài ứng dụng.</p>
    </>}
    {!data && loading && <article className="admin-panel" role="status">Đang tải dữ liệu giám sát...</article>}
  </section>;
}
