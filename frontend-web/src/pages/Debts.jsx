import { usePrivateMoney } from '../contexts/Privacy';
import { useEffect, useState } from 'react';
import { Plus, History, Undo2, Pencil } from 'lucide-react';
import { api } from '../services/api';
import '../styles/Debts.css';

const formatMoney = (value) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value || 0);
const blank = { type: 'payable', counterparty: '', principal: '', description: '', dueAt: '' };

export default function Debts() {
  const money = usePrivateMoney(formatMoney);
  const [data, setData] = useState({ items: [], totals: { payable: 0, receivable: 0 } });
  const [wallets, setWallets] = useState([]);
  const [form, setForm] = useState(blank);
  const [open, setOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState(null);
  const [message, setMessage] = useState('');
  const [historyId, setHistoryId] = useState(null);
  const [paymentDebt, setPaymentDebt] = useState(null);
  const [paymentForm, setPaymentForm] = useState({ walletId: '', amount: '', paidAt: new Date().toISOString().slice(0, 10), note: '' });
  const load = async () => {
    try { const [debts, walletResponse] = await Promise.all([api.get('/debts'), api.get('/wallets')]); setData(debts.data); setWallets(walletResponse.data); }
    catch (error) { setMessage(error.response?.data?.message || 'Không thể tải các khoản nợ'); }
  };
  useEffect(() => { load(); }, []);
  const submit = async (event) => {
    event.preventDefault();
    try {
      const payload = { ...form, principal: Number(form.principal), dueAt: form.dueAt ? new Date(`${form.dueAt}T23:59:59`).toISOString() : null };
      if (editingDebt) {
        await api.put(`/debts/${editingDebt.id}`, { counterparty: payload.counterparty, principal: payload.principal, description: payload.description, dueAt: payload.dueAt });
      } else {
        await api.post('/debts', payload);
      }
      setForm(blank); setEditingDebt(null); setOpen(false); setMessage(editingDebt ? 'Đã cập nhật khoản nợ' : 'Đã tạo khoản nợ/cho vay'); await load();
    } catch (error) { setMessage(error.response?.data?.message || 'Không thể tạo khoản nợ'); }
  };
  const edit = (debt) => {
    setEditingDebt(debt);
    setForm({ type: debt.type, counterparty: debt.counterparty || '', principal: String(debt.principal), description: debt.description || '', dueAt: debt.dueAt ? new Date(debt.dueAt).toISOString().slice(0, 10) : '' });
    setOpen(true);
  };
  const pay = (debt) => {
    if (!wallets.length) return setMessage('Hãy tạo ví trước khi ghi nhận thanh toán');
    setPaymentDebt(debt);
    setPaymentForm({
      walletId: wallets[0]?.id || '',
      amount: String(Math.max(0, Number(debt.principal) - Number(debt.paidAmount))),
      paidAt: new Date().toISOString().slice(0, 10),
      note: ''
    });
  };
  const submitPayment = async (event) => {
    event.preventDefault();
    if (!paymentDebt) return;
    const amount = Number(paymentForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) return setMessage('Số tiền thanh toán phải lớn hơn 0');
    try {
      await api.post(`/debts/${paymentDebt.id}/payments`, {
        walletId: paymentForm.walletId,
        amount,
        paidAt: paymentForm.paidAt ? new Date(`${paymentForm.paidAt}T12:00:00`).toISOString() : undefined,
        note: paymentForm.note.trim() || undefined
      });
      setPaymentDebt(null);
      setMessage('Đã ghi nhận thanh toán');
      await load();
    } catch (error) { setMessage(error.response?.data?.message || 'Không thể ghi nhận thanh toán'); }
  };
  const remove = async (debt) => {
    if (!confirm(`Xóa khoản ghi nhận với ${debt.counterparty}?`)) return;
    try { await api.delete(`/debts/${debt.id}`); setMessage('Đã xóa khoản nợ'); await load(); }
    catch (error) { setMessage(error.response?.data?.message || 'Không thể xóa khoản nợ'); }
  };
  const reversePayment = async (debt, payment) => {
    if (!confirm(`Hoàn tác khoản thanh toán ${money(payment.amount)} của ${debt.counterparty}? Tiền sẽ được điều chỉnh lại trong ví.`)) return;
    try {
      await api.delete(`/debts/${debt.id}/payments/${payment.id}`);
      setMessage('Đã hoàn tác khoản thanh toán và điều chỉnh lại số dư ví');
      await load();
    } catch (error) { setMessage(error.response?.data?.message || 'Không thể hoàn tác khoản thanh toán'); }
  };
  return <div>
    <div className="flex items-center justify-between"><div><p className="text-sm text-slate-500">Theo dõi các khoản phải trả và phải thu</p><h1 className="mt-1 text-2xl font-bold">Khoản nợ</h1></div><button onClick={() => setOpen(true)} className="btn-primary"><Plus size={18}/>Thêm khoản</button></div>
    {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    <div className="mt-5 grid gap-4 sm:grid-cols-2"><div className="card"><p className="text-sm text-slate-500">Cần trả</p><b className="mt-2 block text-2xl text-rose-600">{money(data.totals.payable)}</b></div><div className="card"><p className="text-sm text-slate-500">Cần thu</p><b className="mt-2 block text-2xl text-emerald-600">{money(data.totals.receivable)}</b></div></div>
    <div className="card mt-5 divide-y">{data.items.map((debt) => {
      const remaining = Math.max(0, Number(debt.principal) - Number(debt.paidAmount));
      return <div key={debt.id} className="py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="font-semibold">{debt.counterparty} · {debt.type === 'payable' ? 'Phải trả' : 'Phải thu'}</p><p className="mt-1 text-sm text-slate-500">{debt.description || 'Không có ghi chú'}{debt.dueAt ? ` · Hạn ${new Date(debt.dueAt).toLocaleDateString('vi-VN')}` : ''}</p><p className="mt-1 text-sm">Còn {money(remaining)} / {money(debt.principal)} · {debt.status}</p></div>
          <div className="flex flex-wrap gap-2">
            {remaining > 0 && <button className="btn-secondary" onClick={() => pay(debt)}>Thanh toán</button>}
            <button className="btn-secondary" onClick={() => edit(debt)}><Pencil size={14}/>Sửa</button>
            <button className="btn-secondary" onClick={() => setHistoryId(historyId === debt.id ? null : debt.id)}><History size={15}/>{historyId === debt.id ? 'Ẩn lịch sử' : 'Lịch sử'}</button>
            <button className="btn-secondary" onClick={() => remove(debt)}>Xóa</button>
          </div>
        </div>
        {historyId === debt.id && <div className="mt-3 rounded-xl bg-slate-50 p-3">
          <p className="mb-2 text-sm font-semibold">Lịch sử thanh toán gần đây</p>
          {debt.payments?.length ? <div className="space-y-2">{debt.payments.map((payment) => <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3">
            <div><p className="text-sm font-medium">{money(payment.amount)}</p><p className="text-xs text-slate-500">{new Date(payment.paidAt).toLocaleString('vi-VN')}{payment.note ? ' · ' + payment.note : ''}</p></div>
            <button type="button" className="btn-secondary" onClick={() => reversePayment(debt, payment)}><Undo2 size={14}/>Hoàn tác</button>
          </div>)}</div> : <p className="text-sm text-slate-400">Chưa có lịch sử thanh toán.</p>}
          {debt.payments?.length === 10 && <p className="mt-2 text-xs text-slate-500">Đang hiển thị 10 khoản thanh toán gần nhất.</p>}
        </div>}
      </div>;
    })}{!data.items.length && <p className="py-12 text-center text-sm text-slate-400">Chưa có khoản nợ hoặc cho vay.</p>}</div>
    {paymentDebt && <div className="fixed inset-0 z-30 grid place-items-center bg-slate-950/50 p-4">
      <form onSubmit={submitPayment} className="w-full max-w-md rounded-2xl bg-white p-6">
        <h2 className="text-lg font-bold">Ghi nhận thanh toán</h2>
        <p className="mt-1 text-sm text-slate-500">{paymentDebt.counterparty} · Còn {money(Number(paymentDebt.principal) - Number(paymentDebt.paidAmount))}</p>
        <label className="label mt-4">Ví sử dụng</label>
        <select className="input" value={paymentForm.walletId} onChange={(event) => setPaymentForm({ ...paymentForm, walletId: event.target.value })} required>
          <option value="">Chọn ví</option>
          {wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name} · {wallet.currency} · Số dư {money(wallet.balance)}</option>)}
        </select>
        <label className="label mt-4">Số tiền thanh toán</label>
        <input className="input" type="number" min="0.01" step="0.01" max={Number(paymentDebt.principal) - Number(paymentDebt.paidAmount)} value={paymentForm.amount} onChange={(event) => setPaymentForm({ ...paymentForm, amount: event.target.value })} required/>
        <label className="label mt-4">Ngày thanh toán</label>
        <input className="input" type="date" value={paymentForm.paidAt} onChange={(event) => setPaymentForm({ ...paymentForm, paidAt: event.target.value })} required/>
        <label className="label mt-4">Ghi chú (không bắt buộc)</label>
        <input className="input" maxLength="300" value={paymentForm.note} onChange={(event) => setPaymentForm({ ...paymentForm, note: event.target.value })} placeholder="Ví dụ: Chuyển khoản ngân hàng"/>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => setPaymentDebt(null)}>Hủy</button>
          <button className="btn-primary" disabled={!paymentForm.walletId}>Xác nhận thanh toán</button>
        </div>
      </form>
    </div>}
    {open && <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950/40 p-4"><form onSubmit={submit} className="w-full max-w-md rounded-2xl bg-white p-6"><h2 className="font-bold">{editingDebt ? 'Chỉnh sửa khoản ghi nhận' : 'Thêm khoản ghi nhận'}</h2><label className="label mt-4">Loại</label><select className="input" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}><option value="payable">Tôi đang nợ</option><option value="receivable">Người khác nợ tôi</option></select><label className="label mt-4">Người vay/cho vay</label><input className="input" value={form.counterparty} onChange={(event) => setForm({ ...form, counterparty: event.target.value })} required/><label className="label mt-4">Số tiền</label><input className="input" type="number" min="0.01" step="0.01" value={form.principal} onChange={(event) => setForm({ ...form, principal: event.target.value })} required/><label className="label mt-4">Ngày đến hạn</label><input className="input" type="date" value={form.dueAt} onChange={(event) => setForm({ ...form, dueAt: event.target.value })}/><label className="label mt-4">Ghi chú</label><input className="input" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })}/><div className="mt-6 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => { setOpen(false); setEditingDebt(null); setForm(blank); }}>Hủy</button><button className="btn-primary">Lưu</button></div></form></div>}
  </div>;
}
