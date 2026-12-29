import { useRef, useState } from 'react';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { useFinanceResource, financeError } from '../services/useFinanceResource';
import { usePrivateMoney } from '../contexts/Privacy';
import { formatWalletMoney } from '../utils/walletTransfer';
import { FinancePage, Feedback, ResourceState, SectionHeader, Stat, Field, VndField, ListEmpty } from '../components/FinancePartFourUI';
import { Dialog } from '../components/TransactionEditor';

const kinds = { stock: 'Cổ phiếu', fund: 'Quỹ đầu tư', gold: 'Vàng', deposit: 'Tiền gửi có kỳ hạn', other: 'Khác' };
const empty = { name: '', kind: 'stock', costBasis: '', currentValue: '', note: '' };

function InvestmentEditor({ row, onClose, onSaved }) {
  const [form, setForm] = useState(row ? { ...empty, name: row.name, kind: row.kind, costBasis: String(row.costBasis), currentValue: String(row.currentValue), note: row.note || '' } : empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  async function save(event) {
    event.preventDefault();
    if (lock.current) return;
    setBusy(true); lock.current = true; setError('');
    try {
      const payload = { ...form, costBasis: Number(form.costBasis), currentValue: Number(form.currentValue) };
      if (row) await api.put('/investments/' + row.id, payload);
      else await api.post('/investments', payload);
      onSaved();
    } catch (err) { setError(financeError(err)); }
    finally { setBusy(false); lock.current = false; }
  }
  return <Dialog title={row ? 'Cập nhật khoản đầu tư' : 'Thêm khoản đầu tư'} onClose={onClose} busy={busy}>
    <form onSubmit={save} className="finance-form-grid">
      <Field label="Tên khoản đầu tư" wide><input autoFocus className="input" required maxLength={100} value={form.name} onChange={e => set('name', e.target.value)} disabled={busy} placeholder="Ví dụ: Quỹ tiết kiệm dài hạn"/></Field>
      <Field label="Loại tài sản" wide><select className="input" value={form.kind} onChange={e => set('kind', e.target.value)} disabled={busy}>{Object.entries(kinds).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></Field>
      <VndField label="Tổng vốn đã bỏ ra (VND)" value={form.costBasis} onChange={v => set('costBasis', v)} disabled={busy}/>
      <VndField label="Giá trị hiện tại (VND)" value={form.currentValue} onChange={v => set('currentValue', v)} disabled={busy}/>
      <Field label="Ghi chú" wide><input className="input" maxLength={300} value={form.note} onChange={e => set('note', e.target.value)} disabled={busy}/></Field>
      <div className="finance-wide"><Feedback error={error}/></div>
      <div className="finance-actions finance-wide"><button className="btn-secondary" type="button" disabled={busy} onClick={onClose}>Hủy</button><button className="btn-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu khoản đầu tư'}</button></div>
    </form>
  </Dialog>;
}

export default function Investments() {
  const money = usePrivateMoney(formatWalletMoney);
  const data = useFinanceResource('/investments');
  const [editor, setEditor] = useState(null), [pending, setPending] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const lock = useRef(false);
  async function remove(row) {
    if (lock.current || !window.confirm('Xóa khoản đầu tư "' + row.name + '" khỏi danh mục theo dõi?')) return;
    lock.current = true; setPending(true); setError(''); setMessage('');
    try { await api.delete('/investments/' + row.id); setMessage('Đã xóa khoản đầu tư.'); await data.refresh(); }
    catch (err) { setError(financeError(err)); }
    finally { lock.current = false; setPending(false); }
  }
  const saved = () => { setEditor(null); setError(''); setMessage('Đã lưu khoản đầu tư.'); data.refresh(); };
  const totals = data.value?.totals;
  const rate = row => row.returnPercent === null ? '—' : (row.returnPercent > 0 ? '+' : '') + row.returnPercent.toLocaleString('vi-VN') + '%';
  return <FinancePage title="Danh mục đầu tư" description="Theo dõi vốn, giá trị định giá và lãi/lỗ chưa thực hiện theo số liệu bạn nhập." backTo="/assets" backLabel="Quay lại tài sản ròng">
    <section className="card space-y-4">
      <div className="finance-section-head"><h2 className="font-bold">Tổng quan danh mục · VND</h2><button className="btn-primary" onClick={() => setEditor({})} disabled={pending}><Plus size={17}/>Thêm khoản đầu tư</button></div>
      <ResourceState resource={data}/><Feedback error={error} message={message}/>
      {totals && <div className="finance-stat-grid"><Stat label="Tổng vốn" value={money(totals.costBasis)}/><Stat label="Giá trị hiện tại" value={money(totals.currentValue)}/><Stat label={'Lãi/lỗ · ' + rate(totals)} value={money(totals.gain)} tone={totals.gain >= 0 ? 'finance-positive' : 'finance-negative'}/></div>}
      <p className="finance-hint">Giá trị nhập thủ công, không phải giá trực tuyến. Danh mục chỉ theo dõi, không giao dịch thật và không tự cộng vào tài sản ròng để tránh ghi trùng.</p>
    </section>
    <section className="card space-y-4">
      <SectionHeader title="Các khoản đầu tư" refresh={data.refresh} busy={data.loading || pending}/>
      {data.value?.items.map(row => <article className="finance-record" key={row.id}>
        <div className="finance-section-head"><div><h3 className="font-semibold">{row.name}</h3><p className="text-xs text-slate-500">{kinds[row.kind]} · Định giá {new Date(row.valuedAt).toLocaleDateString('vi-VN')}</p></div><div className="finance-actions"><button className="btn-secondary" aria-label={'Sửa ' + row.name} disabled={pending} onClick={() => setEditor({ row })}><Edit2 size={16}/>Sửa</button><button className="btn-secondary" aria-label={'Xóa ' + row.name} disabled={pending} onClick={() => remove(row)}><Trash2 size={16}/></button></div></div>
        <div className="finance-stat-grid"><Stat label="Vốn" value={money(row.costBasis)}/><Stat label="Giá trị" value={money(row.currentValue)}/><Stat label={'Lãi/lỗ · ' + rate(row)} value={money(row.gain)} tone={row.gain >= 0 ? 'finance-positive' : 'finance-negative'}/></div>
        {row.note && <p className="text-sm text-slate-500">{row.note}</p>}
      </article>)}
      {!data.value?.items.length && <ListEmpty resource={data}>Chưa có khoản đầu tư. Bấm Thêm khoản đầu tư để bắt đầu.</ListEmpty>}
    </section>
    {editor && <InvestmentEditor row={editor.row} onClose={() => setEditor(null)} onSaved={saved}/>}
  </FinancePage>;
}
