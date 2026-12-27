import { useSite } from '../contexts/Site';
import { usePrivateMoney } from '../contexts/Privacy';
import { useEffect, useState } from 'react';
import { Edit2, Plus, Trash2, WalletCards, ArrowLeftRight, History, Undo2 } from 'lucide-react';
import { api } from '../services/api';
import '../styles/Wallets.css';

const formatMoney = (value) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value || 0);
const emptyForm = { name: '', type: 'cash', balance: 0 };

export default function Wallets() {
  const { enabled } = useSite();
  const transfersEnabled = enabled('/transfers');
  const money = usePrivateMoney(formatMoney);
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [transfers, setTransfers] = useState([]);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({ fromWalletId: '', toWalletId: '', amount: '', note: '', transferredAt: new Date().toISOString().slice(0, 10) });

  const load = async () => {
    try {
      const [{ data }, transferResponse] = await Promise.all([api.get('/wallets'), transfersEnabled ? api.get('/wallets/transfers?limit=30') : { data: { items: [] } }]);
      setItems(data);
      setTransfers(transferResponse.data.items || []);
    } catch (error) {
      setMessage(error.response?.data?.message || 'Không thể tải danh sách ví');
    }
  };
  useEffect(() => { load(); if (!transfersEnabled) setTransferOpen(false); }, [transfersEnabled]);

  const submit = async (event) => {
    event.preventDefault();
    try {
      if (editingId) {
        await api.put(`/wallets/${editingId}`, { name: form.name, type: form.type });
      } else {
        await api.post('/wallets', form);
      }
      setOpen(false);
      setEditingId(null);
      setForm(emptyForm);
      setMessage(editingId ? 'Đã cập nhật ví' : 'Đã tạo ví');
      await load();
    } catch (error) {
      setMessage(error.response?.data?.message || 'Không thể lưu ví');
    }
  };

  const edit = (wallet) => {
    setEditingId(wallet.id);
    setForm({ name: wallet.name, type: wallet.type, balance: 0 });
    setOpen(true);
  };

  const submitTransfer = async (event) => {
    event.preventDefault();
    try {
      await api.post('/wallets/transfers', {
        ...transferForm,
        amount: Number(transferForm.amount),
        transferredAt: transferForm.transferredAt ? new Date(`${transferForm.transferredAt}T12:00:00`).toISOString() : undefined
      });
      setTransferOpen(false);
      setTransferForm({ fromWalletId: '', toWalletId: '', amount: '', note: '', transferredAt: new Date().toISOString().slice(0, 10) });
      setMessage('Đã chuyển tiền giữa hai ví');
      await load();
    } catch (error) { setMessage(error.response?.data?.message || 'Không thể chuyển tiền'); }
  };

  const reverseTransfer = async (transfer) => {
    if (!confirm(`Hoàn tác giao dịch chuyển ${money(transfer.amount)} từ ${transfer.fromWallet?.name} sang ${transfer.toWallet?.name}? Số tiền sẽ được chuyển ngược lại.`)) return;
    try {
      await api.delete(`/wallets/transfers/${transfer.id}`);
      setMessage('Đã hoàn tác giao dịch chuyển tiền');
      await load();
    } catch (error) { setMessage(error.response?.data?.message || 'Không thể hoàn tác giao dịch'); }
  };

  const remove = async (id) => {
    if (!confirm('Xóa ví này?')) return;
    try {
      await api.delete(`/wallets/${id}`);
      setMessage('Đã xóa ví');
      await load();
    } catch (error) {
      setMessage(error.response?.data?.message || 'Không thể xóa ví');
    }
  };

  const closeForm = () => {
    setOpen(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  return (
    <div>
      <div className="flex justify-between">
        <div><p className="text-sm text-slate-500">Tài khoản của bạn</p><h1 className="mt-1 text-2xl font-bold">Ví tiền</h1></div>
        <div className="flex gap-2">{transfersEnabled && <button onClick={() => setTransferOpen(true)} className="btn-secondary"><ArrowLeftRight size={17}/>Chuyển tiền</button>}<button onClick={() => { setEditingId(null); setForm(emptyForm); setOpen(true); }} className="btn-primary"><Plus size={18}/>Thêm ví</button></div>
      </div>
      {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((wallet) => (
          <div className="card" key={wallet.id}>
            <div className="flex items-center justify-between">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600"><WalletCards/></div>
              <div>
                <button onClick={() => edit(wallet)} className="mr-3 text-slate-400 hover:text-emerald-600" aria-label="Sửa ví"><Edit2 size={17}/></button>
                <button onClick={() => remove(wallet.id)} className="text-slate-400 hover:text-red-500" aria-label="Xóa ví"><Trash2 size={17}/></button>
              </div>
            </div>
            <p className="mt-5 text-sm text-slate-500">{wallet.name}</p>
            <p className="mt-1 text-2xl font-bold">{money(wallet.balance)}</p>
            <p className="mt-2 text-xs uppercase text-slate-400">{wallet.type} · {wallet.currency}</p>
          </div>
        ))}
        {!items.length && <div className="card col-span-full py-12 text-center text-sm text-slate-400">Chưa có ví tiền</div>}
      </div>
      {transfersEnabled && <section className="card mt-6">
        <div className="flex items-center gap-2"><History size={18}/><h2 className="font-semibold">Lịch sử chuyển tiền</h2></div>
        {transfers.length ? <div className="mt-3 divide-y">{transfers.map((transfer) => <div key={transfer.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0"><p className="font-medium">{transfer.fromWallet?.name || 'Ví nguồn'} <span className="text-slate-400">→</span> {transfer.toWallet?.name || 'Ví nhận'}</p><p className="mt-1 text-xs text-slate-500">{new Date(transfer.transferredAt).toLocaleString('vi-VN')}{transfer.note ? ` · ${transfer.note}` : ''}</p></div>
          <div className="flex items-center gap-3"><b>{money(transfer.amount)}</b><button type="button" className="btn-secondary" onClick={() => reverseTransfer(transfer)}><Undo2 size={14}/>Hoàn tác</button></div>
        </div>)}</div> : <p className="mt-3 text-sm text-slate-400">Chưa có giao dịch chuyển tiền.</p>}
      </section>}
      {transfersEnabled && transferOpen && <div className="fixed inset-0 z-30 grid place-items-center bg-slate-950/50 p-4">
        <form onSubmit={submitTransfer} className="w-full max-w-md rounded-2xl bg-white p-6">
          <h2 className="text-lg font-bold">Chuyển tiền giữa các ví</h2>
          <label className="label mt-4">Ví chuyển</label>
          <select className="input" value={transferForm.fromWalletId} onChange={(event) => setTransferForm({ ...transferForm, fromWalletId: event.target.value })} required><option value="">Chọn ví nguồn</option>{items.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name} · {wallet.currency} · {money(wallet.balance)}</option>)}</select>
          <label className="label mt-4">Ví nhận</label>
          <select className="input" value={transferForm.toWalletId} onChange={(event) => setTransferForm({ ...transferForm, toWalletId: event.target.value })} required><option value="">Chọn ví đích</option>{items.filter((wallet) => wallet.id !== transferForm.fromWalletId && (!transferForm.fromWalletId || wallet.currency === items.find((item) => item.id === transferForm.fromWalletId)?.currency)).map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name} · {wallet.currency}</option>)}</select>
          <label className="label mt-4">Số tiền</label>
          <input className="input" type="number" min="0.01" step="0.01" value={transferForm.amount} onChange={(event) => setTransferForm({ ...transferForm, amount: event.target.value })} required/>
          <label className="label mt-4">Ngày chuyển</label>
          <input className="input" type="date" value={transferForm.transferredAt} onChange={(event) => setTransferForm({ ...transferForm, transferredAt: event.target.value })} required/>
          <label className="label mt-4">Ghi chú</label>
          <input className="input" maxLength="500" value={transferForm.note} onChange={(event) => setTransferForm({ ...transferForm, note: event.target.value })}/>
          <div className="mt-6 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setTransferOpen(false)}>Hủy</button><button className="btn-primary" disabled={!transferForm.fromWalletId || !transferForm.toWalletId}>Xác nhận chuyển</button></div>
        </form>
      </div>}
      {open && (
        <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950/40 p-4">
          <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-6">
            <h2 className="font-bold">{editingId ? 'Sửa ví' : 'Tạo ví mới'}</h2>
            <div className="mt-5"><label className="label">Tên ví</label><input className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required/></div>
            <div className="mt-4"><label className="label">Loại ví</label><select className="input" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}><option value="cash">Tiền mặt</option><option value="bank">Ngân hàng</option><option value="ewallet">Ví điện tử</option></select></div>
            {!editingId && <div className="mt-4"><label className="label">Số dư ban đầu</label><input className="input" type="number" step="0.01" value={form.balance} onChange={(event) => setForm({ ...form, balance: Number(event.target.value) })}/></div>}
            <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={closeForm} className="btn-secondary">Hủy</button><button className="btn-primary">{editingId ? 'Lưu thay đổi' : 'Tạo ví'}</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
