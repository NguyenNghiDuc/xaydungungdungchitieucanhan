import { useRef, useState } from 'react';
import { Download, CalendarCheck } from 'lucide-react';
import { api } from '../services/api';
import { useFinanceResource, financeError } from '../services/useFinanceResource';
import { usePrivateMoney } from '../contexts/Privacy';
import { formatWalletMoney } from '../utils/walletTransfer';
import { shiftedMonth } from '../utils/financePartFour';
import { Feedback, ResourceState, SectionHeader, Stat, Field } from './FinancePartFourUI';

function csvCell(value) {
  const text = String(value ?? '');
  return '"' + (/^[\s]*[=+@-]/.test(text) && Number.isNaN(Number(text)) ? "'" : '') + text.replace(/"/g, '""') + '"';
}
function download(row) {
  const rows = [
    ['Báo cáo tháng', row.month], ['Tạo lúc', row.generatedAt], ['Múi giờ', row.summary.timezone],
    [], ['Tiền tệ', 'Thu nhập', 'Chi tiêu', 'Chênh lệch', 'Số giao dịch'],
    ...row.summary.currencies.map(item => [item.currency, item.income, item.expense, item.remaining, item.count]),
    [], ['Danh mục chi VND', 'Số tiền'], ...row.summary.topExpenses.map(item => [item.name, item.amount])
  ];
  const url = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(line => line.map(csvCell).join(',')).join('\r\n')], {type:'text/csv;charset=utf-8'}));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'safespend-' + row.month + '.csv'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function MonthlySummaries() {
  const money = usePrivateMoney(formatWalletMoney);
  const resource = useFinanceResource('/reports/monthly-summaries');
  const [month, setMonth] = useState(shiftedMonth(-1));
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const lock = useRef(false);
  const row = resource.value?.find(item => item.month === month);
  async function generate(event) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const { data } = await api.post('/reports/monthly-summaries/' + month);
      resource.setValue(current => [data, ...(current || []).filter(item => item.month !== data.month)].sort((a,b) => b.month.localeCompare(a.month)));
      setMessage('Đã cập nhật báo cáo tháng ' + month + '.');
    } catch (err) { setError(financeError(err)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <section className="card mt-5 finance-panel space-y-4" id="monthly-summaries">
    <SectionHeader title={<span className="flex items-center gap-2"><CalendarCheck size={19}/>Báo cáo cuối tháng</span>} refresh={resource.refresh} busy={resource.loading || busy}/>
    <p className="text-sm text-slate-500">Máy chủ tự tổng hợp tháng vừa kết thúc theo giờ Việt Nam. Báo cáo được lưu để xem lại; tạo lại nếu có chỉnh sửa giao dịch của tháng cũ.</p>
    <ResourceState resource={resource}/><Feedback error={error} message={message}/>
    <form className="finance-section-head" onSubmit={generate}>
      <Field label="Tháng báo cáo"><input className="input" type="month" required min="2000-01" max={shiftedMonth(-1)} value={month} disabled={busy} onChange={e => { setMonth(e.target.value); setMessage(''); setError(''); }}/></Field>
      <div className="finance-actions"><button className="btn-primary" disabled={busy || resource.loading}>{busy ? 'Đang tổng hợp…' : row ? 'Tạo lại báo cáo' : 'Tạo báo cáo'}</button>{row && <button type="button" className="btn-secondary" onClick={() => download(row)} disabled={busy}><Download size={16}/>CSV</button>}</div>
    </form>
    {resource.value?.length > 0 && <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-slate-500">Tháng đã lưu:</span><select className="input max-w-xs" aria-label="Chọn báo cáo đã lưu" value={row ? month : ''} onChange={e => { if(e.target.value) setMonth(e.target.value); }} disabled={busy}><option value="">Chọn tháng</option>{resource.value.map(item => <option value={item.month} key={item.id}>{item.month}</option>)}</select></div>}
    {row ? <>
      <p className="text-xs text-slate-500">Tổng hợp lúc {new Date(row.generatedAt).toLocaleString('vi-VN')} · Không tính chuyển ví vào thu/chi.</p>
      {row.summary.currencies.map(item => <article className="finance-record" key={item.currency}>
        <div className="finance-section-head"><h3 className="font-semibold">{item.currency}</h3><span className="text-xs text-slate-500">{item.count} giao dịch</span></div>
        <div className="finance-stat-grid"><Stat label="Thu" value={money(item.income, item.currency)}/><Stat label="Chi" value={money(item.expense, item.currency)}/><Stat label="Chênh lệch thu − chi" value={money(item.remaining, item.currency)} tone={Number(item.remaining) >= 0 ? 'finance-positive' : 'finance-negative'}/></div>
      </article>)}
      {row.summary.topExpenses.length > 0 && <div><h3 className="font-semibold">Danh mục chi nhiều nhất · VND</h3><div className="divide-y mt-2">{row.summary.topExpenses.map(item => <div key={item.categoryId || 'none'} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>{item.name}</span><b>{money(item.amount)}</b></div>)}</div></div>}
    </> : !resource.loading && !resource.error && <p className="finance-empty">Chưa có báo cáo của tháng đã chọn. Bấm Tạo báo cáo để tổng hợp.</p>}
  </section>;
}
