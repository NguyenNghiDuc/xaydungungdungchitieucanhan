import { useSite } from '../contexts/Site';
import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../services/api';
import MonthlySummaries from '../components/MonthlySummaries';
import '../styles/Reports.css';

const money = (value) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value || 0);
const dateInput = (date) => date.toISOString().slice(0, 10);

export default function Reports() {
  const { enabled } = useSite();
  const now = new Date();
  const [range, setRange] = useState({ from: dateInput(new Date(now.getFullYear(), now.getMonth(), 1)), to: dateInput(now) });
  const [report, setReport] = useState(null);
  const [comparison, setComparison] = useState([]);
  const [anomalies, setAnomalies] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setError('');
    try {
      const { data } = await api.get('/reports/summary', {
        params: { from: new Date(`${range.from}T00:00:00.000Z`).toISOString(), to: new Date(`${range.to}T23:59:59.999Z`).toISOString() }
      });
      setReport(data);
      const comparisonResponse = await api.get('/reports/monthly-comparison', { params: { months: 6 } });
      setComparison(comparisonResponse.data.months || []);
      const anomalyResponse = await api.get('/reports/spending-anomalies');
      setAnomalies(anomalyResponse.data.anomalies || []);
    } catch (failure) { setError(failure.response?.data?.message || 'Không thể tải báo cáo'); }
  };
  useEffect(() => { load(); }, []);
  const exportReport = async (format) => {
    setBusy(true); setError('');
    try {
      const { data } = await api.get('/reports/export', {
        params: {
          from: new Date(`${range.from}T00:00:00.000Z`).toISOString(),
          to: new Date(`${range.to}T23:59:59.999Z`).toISOString(),
          format
        },
        responseType: 'blob'
      });
      const url = URL.createObjectURL(data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `safespend-report.${format}`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (failure) { setError(failure.response?.data?.message || 'Không thể xuất báo cáo'); }
    finally { setBusy(false); }
  };
  const askAi = async () => {
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/ai/report', {
        from: new Date(`${range.from}T00:00:00.000Z`).toISOString(),
        to: new Date(`${range.to}T23:59:59.999Z`).toISOString()
      });
      window.alert(data.report);
    } catch (failure) { setError(failure.response?.data?.message || 'Không thể tạo báo cáo AI'); }
    finally { setBusy(false); }
  };
  return <div>
    <div><p className="text-sm text-slate-500">Tổng hợp tài chính từ dữ liệu tài khoản</p><h1 className="mt-1 text-2xl font-bold">Báo cáo</h1></div>
    <MonthlySummaries/>
    <div className="card mt-5 flex flex-wrap items-end gap-3"><label className="text-sm">Từ ngày<input className="input mt-1" type="date" value={range.from} onChange={(event) => setRange({ ...range, from: event.target.value })}/></label><label className="text-sm">Đến ngày<input className="input mt-1" type="date" value={range.to} onChange={(event) => setRange({ ...range, to: event.target.value })}/></label><button onClick={load} className="btn-primary">Lọc dữ liệu</button><div className="ml-auto flex flex-wrap gap-2"><button disabled={busy} onClick={() => exportReport('csv')} className="btn-secondary"><Download size={16}/>CSV</button><button disabled={busy} onClick={() => exportReport('xlsx')} className="btn-secondary"><FileSpreadsheet size={16}/>Excel</button><button disabled={busy} onClick={() => exportReport('pdf')} className="btn-secondary"><FileText size={16}/>PDF</button></div></div>
    {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {report && <>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[['Thu nhập',report.income],['Chi tiêu',report.expense],['Còn lại',report.remaining],['Tài sản ròng',report.netWorth]].map(([label,value])=><div className="card" key={label}><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-xl font-bold">{money(value)}</p></div>)}</div>

      <section className="card mt-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-bold">Xu hướng tài chính 6 tháng</h2><p className="mt-1 text-sm text-slate-500">So sánh thu nhập và chi tiêu từng tháng với tháng liền trước.</p></div>
          {comparison.length > 1 && <div className="text-right text-xs text-slate-500">Tháng gần nhất: <b className="text-slate-700">{comparison[comparison.length - 1].period}</b></div>}
        </div>
        <div className="mt-4 h-72">
          {comparison.length ? <ResponsiveContainer><BarChart data={comparison}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="period"/><YAxis/><Tooltip formatter={(value) => money(value)}/><Bar dataKey="income" name="Thu nhập" fill="#10b981" radius={[5,5,0,0]}/><Bar dataKey="expense" name="Chi tiêu" fill="#fb7185" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer> : <p className="grid h-full place-items-center text-sm text-slate-400">Chưa có dữ liệu so sánh.</p>}
        </div>
        {comparison.length > 1 && <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Thu nhập so với tháng trước</p><p className="mt-1 text-lg font-bold text-emerald-800">{comparison[comparison.length - 1].incomeChange > 0 ? '+' : ''}{comparison[comparison.length - 1].incomeChange ?? 0}%</p></div>
          <div className="rounded-xl bg-rose-50 p-3"><p className="text-xs text-rose-700">Chi tiêu so với tháng trước</p><p className="mt-1 text-lg font-bold text-rose-800">{comparison[comparison.length - 1].expenseChange > 0 ? '+' : ''}{comparison[comparison.length - 1].expenseChange ?? 0}%</p></div>
        </div>}
      </section>
      <div className="mt-5 grid gap-5 lg:grid-cols-2"><section className="card"><h2 className="font-bold">Thu chi theo tháng</h2><div className="mt-4 h-72"><ResponsiveContainer><BarChart data={report.monthly.map((entry) => ({ period: entry.period, ...(entry.type === 'income' ? { income: entry.amount } : { expense: entry.amount }) }))}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="period"/><YAxis/><Tooltip formatter={(value) => money(value)}/><Bar dataKey="income" name="Thu nhập" fill="#10b981"/><Bar dataKey="expense" name="Chi tiêu" fill="#fb7185"/></BarChart></ResponsiveContainer></div></section>
      <section className="card"><h2 className="font-bold">Chi tiêu theo danh mục</h2><div className="mt-4 space-y-3">{report.byCategory.map((category)=><div key={category.categoryId}><div className="flex justify-between text-sm"><span>{category.name}</span><b>{money(category.amount)}</b></div><div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${Math.min(100, category.amount / (report.byCategory[0]?.amount || 1) * 100)}%`, backgroundColor: category.color }}/></div></div>)}{!report.byCategory.length && <p className="py-8 text-center text-sm text-slate-400">Chưa có chi tiêu trong kỳ</p>}</div></section></div>

      <section className="card mt-5">
        <h2 className="font-bold">Phát hiện chi tiêu bất thường</h2>
        <p className="mt-1 text-sm text-slate-500">So sánh chi tiêu tháng này với trung bình mỗi tháng trong 3 tháng trước. Chỉ hiển thị mức tăng ít nhất 50% và chi tiêu từ 100.000đ.</p>
        {anomalies.length ? <div className="mt-4 space-y-3">{anomalies.map((item) => <div key={item.categoryId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-100 bg-amber-50 p-3"><div><p className="font-semibold">{item.name}</p><p className="text-xs text-slate-600">Trung bình trước đây: {money(item.previousMonthlyAverage)}</p></div><div className="text-right"><p className="font-bold text-amber-800">{money(item.spent)}</p><p className="text-xs text-amber-700">Tăng {item.increasePercent}%</p></div></div>)}</div> : <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Chưa phát hiện danh mục nào tăng chi tiêu bất thường theo ngưỡng hiện tại.</p>}
      </section>
      <section className="card mt-5">
        <h2 className="font-bold">Gợi ý kế hoạch tiết kiệm</h2>
        <p className="mt-1 text-sm text-slate-500">Gợi ý tham khảo dựa trên chênh lệch thu nhập và chi tiêu trong khoảng thời gian đang chọn.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Số dư thu chi</p><p className="mt-1 font-bold">{money(report.remaining)}</p></div>
          <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Có thể dành 20%</p><p className="mt-1 font-bold text-emerald-800">{money(Math.max(0, report.remaining * 0.2))}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Đã tích lũy ở mục tiêu</p><p className="mt-1 font-bold">{money(report.goalSaved)}</p></div>
        </div>
        {report.remaining <= 0 && <p className="mt-3 text-sm text-amber-700">Chi tiêu đang bằng hoặc cao hơn thu nhập trong kỳ. Hãy xem lại các khoản không thiết yếu trước khi đặt mục tiêu tiết kiệm.</p>}
      </section>
      <div className="card mt-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Tóm tắt định kỳ</h2>{enabled('/ai') && <button disabled={busy} onClick={askAi} className="btn-secondary">Tạo tóm tắt bằng AI</button>}</div><div className="mt-3 grid gap-3 text-sm sm:grid-cols-3"><p>Giá trị tài sản: <b>{money(report.totalAssets)}</b></p><p>Nợ phải trả: <b>{money(report.totalLiabilities)}</b></p><p>Tỷ lệ tiết kiệm: <b>{report.savingsRate}%</b></p></div></div>
    </>}
  </div>;
}
