import { useRef, useState } from 'react';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { useFinanceResource, financeError } from '../services/useFinanceResource';
import { usePrivateMoney } from '../contexts/Privacy';
import { formatWalletMoney } from '../utils/walletTransfer';
import { shiftedMonth } from '../utils/financePartFour';
import { FinancePage, Feedback, ResourceState, SectionHeader, Stat, Field, VndField, ListEmpty } from '../components/FinancePartFourUI';
import { Dialog } from '../components/TransactionEditor';

const statuses = { completed: 'Đã đạt mục tiêu', overdue: 'Quá hạn', on_track: 'Đủ theo kế hoạch', shortfall: 'Dự kiến thiếu' };
function PlanEditor({ row, onClose, onSaved }) {
  const [form, setForm] = useState(row ? {
    name: row.name, targetAmount: String(row.targetAmount), savedAmount: String(row.savedAmount), monthlyContribution: String(row.monthlyContribution), targetMonth: row.targetMonth, note: row.note || ''
  } : { name: '', targetAmount: '', savedAmount: '0', monthlyContribution: '', targetMonth: shiftedMonth(12), note: '' });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lock = useRef(false);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  async function save(event) {
    event.preventDefault();
    if (lock.current) return;
    setBusy(true); setError(''); lock.current = true;
    try {
      const payload = { ...form, targetAmount: Number(form.targetAmount), savedAmount: Number(form.savedAmount), monthlyContribution: Number(form.monthlyContribution) };
      if (row) await api.put('/long-term-plans/' + row.id, payload);
      else await api.post('/long-term-plans', payload);
      onSaved();
    } catch(err) { setError(financeError(err)); }
    finally { setBusy(false); lock.current = false; }
  }
  return <Dialog title={row ? 'Cập nhật kế hoạch dài hạn' : 'Tạo kế hoạch dài hạn'} busy={busy} onClose={onClose}>
    <form className="finance-form-grid" onSubmit={save}>
      <Field label="Tên mục tiêu" wide><input autoFocus className="input" required maxLength={100} value={form.name} onChange={e => set('name', e.target.value)} disabled={busy} placeholder="Ví dụ: Mua nhà, học thạc sĩ"/></Field>
      <VndField label="Số tiền mục tiêu (VND)" value={form.targetAmount} onChange={v => set('targetAmount', v)} min={1} disabled={busy}/>
      <VndField label="Đã tích lũy (VND)" value={form.savedAmount} onChange={v => set('savedAmount', v)} disabled={busy}/>
      <VndField label="Dự kiến góp mỗi tháng (VND)" value={form.monthlyContribution} onChange={v => set('monthlyContribution', v)} disabled={busy}/>
      <Field label="Tháng hoàn thành"><input className="input" type="month" required min={row && row.targetMonth < shiftedMonth(1) ? row.targetMonth : shiftedMonth(1)} max={shiftedMonth(360)} value={form.targetMonth} onChange={e => set('targetMonth', e.target.value)} disabled={busy}/></Field>
      <Field label="Ghi chú" wide><input className="input" maxLength={300} value={form.note} onChange={e => set('note', e.target.value)} disabled={busy}/></Field>
      <p className="finance-hint finance-wide">Tính theo các khoản góp từ tháng sau đến tháng kết thúc, không giả định lãi suất hoặc lạm phát.</p>
      <div className="finance-wide"><Feedback error={error}/></div>
      <div className="finance-actions finance-wide"><button className="btn-secondary" type="button" onClick={onClose} disabled={busy}>Hủy</button><button className="btn-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu kế hoạch'}</button></div>
    </form>
  </Dialog>;
}
export default function LongTermPlans() {
  const money = usePrivateMoney(formatWalletMoney);
  const resource = useFinanceResource('/long-term-plans');
  const [editor, setEditor] = useState(null), [pending, setPending] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const lock = useRef(false);
  async function remove(row) {
    if (lock.current || !window.confirm('Xóa kế hoạch "' + row.name + '"?')) return;
    lock.current = true; setPending(true); setError(''); setMessage('');
    try { await api.delete('/long-term-plans/' + row.id); setMessage('Đã xóa kế hoạch.'); await resource.refresh(); }
    catch(err) { setError(financeError(err)); }
    finally { lock.current = false; setPending(false); }
  }
  return <FinancePage title="Kế hoạch tài chính dài hạn" description="Lập mục tiêu từ 1 đến 360 tháng, kiểm tra số tiền còn thiếu và lịch góp dự kiến." backTo="/goals" backLabel="Quay lại mục tiêu tiết kiệm">
    <section className="card space-y-4">
      <div className="finance-section-head"><h2 className="font-bold">Kế hoạch của bạn</h2><button className="btn-primary" disabled={pending} onClick={() => setEditor({})}><Plus size={17}/>Tạo kế hoạch</button></div>
      <ResourceState resource={resource}/><Feedback error={error} message={message}/>
      <p className="finance-hint">Các khoản đã tích lũy và dự kiến góp được nhập thủ công, không thay đổi số dư ví. Mô phỏng không bao gồm lãi đầu tư, phí hay lạm phát.</p>
      {resource.value?.map(row => <article className="finance-record" key={row.id}>
        <div className="finance-section-head"><div><h3 className="font-semibold">{row.name}</h3><p className="text-xs text-slate-500">Đến {row.targetMonth.slice(5)}/{row.targetMonth.slice(0,4)} · {row.remainingMonths} tháng góp còn lại</p></div><span className={'finance-badge ' + (['completed','on_track'].includes(row.status) ? 'finance-positive' : 'finance-negative')}>{statuses[row.status]}</span></div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>Đã tích lũy {money(row.savedAmount)} / {money(row.targetAmount)}</span><strong>{Math.round(row.progress)}%</strong></div>
        <progress className="finance-progress" max="100" value={row.progress} aria-label={'Tiến độ ' + row.name}/>
        <div className="finance-stat-grid"><Stat label="Góp dự kiến mỗi tháng" value={money(row.monthlyContribution)}/><Stat label="Cần góp mỗi tháng" value={row.requiredMonthly === null ? 'Đã hết hạn' : money(row.requiredMonthly)}/><Stat label="Dự kiến khi kết thúc" value={money(row.projected)}/><Stat label="Thiếu so với mục tiêu" value={money(row.gap)} tone={row.gap ? 'finance-negative' : 'finance-positive'}/></div>
        {row.note && <p className="text-sm text-slate-500">{row.note}</p>}
        <div className="finance-actions"><button className="btn-secondary" disabled={pending} onClick={() => setEditor({ row })}><Edit2 size={16}/>Cập nhật</button><button className="btn-secondary" aria-label={'Xóa ' + row.name} disabled={pending} onClick={() => remove(row)}><Trash2 size={16}/></button></div>
      </article>)}
      {!resource.value?.length && <ListEmpty resource={resource}>Chưa có kế hoạch. Tạo mục tiêu dài hạn đầu tiên của bạn.</ListEmpty>}
    </section>
    {editor && <PlanEditor row={editor.row} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); setMessage('Đã lưu kế hoạch.'); setError(''); resource.refresh(); }}/>}
  </FinancePage>;
}
