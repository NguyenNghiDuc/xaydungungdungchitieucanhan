import { useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import '../../styles/Admin/AdminReports.css';

export default function AdminReports({ summaryOnly = false }) {
  const [data, setData] = useState(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [appliedRange, setAppliedRange] = useState({ from: '', to: '' });
  const requestId = useRef(0);

  const rangeParams = (range) => ({
    ...(range.from ? { from: range.from } : {}),
    ...(range.to ? { to: range.to } : {})
  });

  async function load(range = { from, to }) {
    if (range.from && range.to && range.from > range.to) {
      setError('Ngày bắt đầu không được sau ngày kết thúc.');
      return;
    }
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/admin/reports', { params: rangeParams(range) });
      if (currentRequest === requestId.current) {
        setData(response.data);
        setAppliedRange(range);
      }
    } catch (err) {
      if (currentRequest === requestId.current) {
        setError(err.response?.data?.message || 'Không thể tải báo cáo.');
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    load({ from: '', to: '' });
    return () => { requestId.current += 1; };
  }, []);

  async function exportCsv() {
    if (appliedRange.from && appliedRange.to && appliedRange.from > appliedRange.to) {
      setError('Khoảng ngày không hợp lệ.');
      return;
    }
    setExporting(true);
    setError('');
    try {
      const response = await api.get('/admin/reports/export.csv', {
        params: rangeParams(appliedRange),
        responseType: 'blob'
      });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'safespend-admin-transactions.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      if (err.response?.status === 413) {
        setError('Báo cáo có hơn 50.000 giao dịch. Hãy chọn khoảng ngày hẹp hơn để xuất đầy đủ dữ liệu.');
      } else {
        setError(err.response?.data?.message || 'Không thể xuất CSV.');
      }
    } finally {
      setExporting(false);
    }
  }

  const stats = data ? [
    ['Người dùng', data.users],
    ['Giao dịch', data.transactions],
    ['Ví', data.wallets],
    ['Ngân sách', data.budgets],
    ['Thu nhập', Number(data.income?.amount || 0).toLocaleString('vi-VN') + ' ₫'],
    ['Chi tiêu', Number(data.expense?.amount || 0).toLocaleString('vi-VN') + ' ₫'],
    ['Chênh lệch', Number(data.net || 0).toLocaleString('vi-VN') + ' ₫']
  ] : [];

  return (
    <section className="admin-page admin-page-reports">
      <div className="admin-reports-heading">
        <div>
          <h1>Báo cáo quản trị</h1>
          <p>Người dùng, ví và ngân sách là tổng hiện tại của hệ thống; số giao dịch, thu nhập và chi tiêu được tính theo khoảng ngày đã chọn.</p>
        </div>
      </div>
      <div className="admin-panel admin-reports-filters">
        <label>
          Từ ngày
          <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label>
          Đến ngày
          <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        </label>
        <div className="admin-reports-actions">
          <button type="button" onClick={() => load()} disabled={loading || exporting}>
            {loading ? 'Đang tải...' : 'Áp dụng'}
          </button>
          {!summaryOnly && <button type="button" onClick={exportCsv} disabled={!data || loading || exporting}>
            {exporting ? 'Đang xuất...' : 'Xuất CSV giao dịch'}
          </button>}
        </div>
      </div>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {loading && !data && <p className="admin-reports-status" role="status">Đang tải dữ liệu báo cáo...</p>}
      {data && (
        <div className="admin-stat-grid">
          {stats.map(([label, value]) => (
            <article className="admin-stat-card" key={label}>
              <small>{label}</small>
              <strong>{value}</strong>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
