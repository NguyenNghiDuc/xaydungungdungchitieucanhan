import { useSite } from '../contexts/Site';
import { usePrivateMoney } from '../contexts/Privacy';
import { useState } from 'react';
import TransferHistory from '../components/TransferHistory';
import { useWalletTransfers } from '../services/useWalletTransfers';
import { formatWalletMoney } from '../utils/walletTransfer';
import { Edit2, Plus, Trash2, WalletCards, ArrowLeftRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import '../styles/Wallets.css';

const emptyForm = { name: '', type: 'cash', balance: 0 };
const bankProviders = ['Vietcombank', 'VietinBank', 'BIDV', 'Techcombank', 'VPBank', 'MB Bank', 'ACB', 'TPBank', 'Sacombank', 'Agribank', 'VIB', 'HDBank'];
const ewalletProviders = ['ZaloPay', 'ShopeePay', 'MoMo', 'Viettel Money', 'VNPay', 'GrabPay'];

export default function Wallets() {
  const { enabled } = useSite();
  const transfersEnabled = enabled('/transfers');
  const money = usePrivateMoney(formatWalletMoney);
  const data = useWalletTransfers(transfersEnabled);
  const items = data.wallets;
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositForm, setDepositForm] = useState({ walletId: '', amount: '', note: 'Nạp tiền vào ví' });
  const [depositError, setDepositError] = useState('');
  const [depositing, setDepositing] = useState(false);

  const load = data.refresh;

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

  const openDeposit = () => {
    setDepositError('');
    setDepositForm({ walletId: items[0]?.id || '', amount: '', note: 'Nạp tiền vào ví' });
    setDepositOpen(true);
  };

  const submitDeposit = async (event) => {
    event.preventDefault();
    setDepositError('');
    setDepositing(true);
    try {
      await api.post(`/wallets/${depositForm.walletId}/adjustments`, {
        type: 'income',
        amount: Number(depositForm.amount),
        note: depositForm.note.trim() || 'Nạp tiền vào ví'
      });
      setDepositOpen(false);
      setMessage('Đã nạp tiền và cập nhật số dư ví. Khoản này được ghi nhận là thu nhập.');
      await load();
    } catch (error) {
      setDepositError(error.response?.data?.message || 'Không thể nạp tiền vào ví.');
    } finally {
      setDepositing(false);
    }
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

  const providerOptions = form.type === 'bank' ? bankProviders : form.type === 'ewallet' ? ewalletProviders : [];
  const selectedProvider = providerOptions.includes(form.name) ? form.name : 'other';

  const selectProvider = (provider) => {
    setForm((current) => ({
      ...current,
      name: provider === 'other' ? '' : provider
    }));
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm text-slate-500">Tài khoản của bạn</p><h1 className="mt-1 text-2xl font-bold">Ví tiền</h1></div>
        <div className="flex flex-wrap gap-2">{enabled('/reconciliation') && <Link to="/reconciliation" className="btn-secondary">Đối soát ví</Link>}{transfersEnabled && <Link to="/transfers" className="btn-secondary"><ArrowLeftRight size={17}/>Chuyển tiền</Link>}<button onClick={() => { setEditingId(null); setForm(emptyForm); setOpen(true); }} className="btn-primary"><Plus size={18}/>Thêm ví</button></div>
      </div>
      {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
      <section className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-emerald-800 to-emerald-600 p-5 text-white shadow-lg shadow-emerald-900/10">
        <div>
          <h2 className="text-lg font-bold">Vừa nạp tiền vào tài khoản?</h2>
          <p className="mt-1 text-sm text-emerald-50">Ghi nhận khoản tiền vào ví để cập nhật số dư và báo cáo thu.</p>
        </div>
        <button type="button" onClick={openDeposit} disabled={!items.length || data.walletLoading || !!data.walletError} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-emerald-800 shadow-sm transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60">
          <Plus size={18}/>Nạp tiền vào ví
        </button>
      </section>
      {data.walletLoading && <p className="mt-4 text-sm text-slate-500" role="status">Đang tải danh sách ví…</p>}
      {data.walletError && <p className="transfer-alert mt-4" role="alert">{data.walletError} <button type="button" className="underline" onClick={data.loadWallets}>Thử lại</button></p>}
      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((wallet) => (
          <div className="card min-w-0 break-words" key={wallet.id}>
            <div className="flex items-center justify-between">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600"><WalletCards/></div>
              <div>
                <button onClick={() => edit(wallet)} className="mr-3 text-slate-400 hover:text-emerald-600" aria-label="Sửa ví"><Edit2 size={17}/></button>
                <button onClick={() => remove(wallet.id)} className="text-slate-400 hover:text-red-500" aria-label="Xóa ví"><Trash2 size={17}/></button>
              </div>
            </div>
            <p className="mt-5 text-sm text-slate-500">{wallet.name}</p>
            <p className="mt-1 text-2xl font-bold">{money(wallet.balance, wallet.currency)}</p>
            <p className="mt-2 text-xs uppercase text-slate-400">{wallet.type} · {wallet.currency}</p>
          </div>
        ))}
        {!data.walletLoading && !data.walletError && !items.length && <div className="card col-span-full py-12 text-center text-sm text-slate-400">Chưa có ví tiền</div>}
      </div>
      {transfersEnabled && <TransferHistory data={data} onReversed={async () => { setMessage('Đã hoàn tác giao dịch chuyển tiền'); await load(); }}/>}
      {depositOpen && <div className="fixed inset-0 z-30 grid place-items-center bg-slate-950/50 p-4">
        <form onSubmit={submitDeposit} aria-labelledby="deposit-title" className="w-full max-w-md max-h-[calc(100dvh-32px)] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
          <h2 id="deposit-title" className="text-lg font-bold">Nạp tiền vào ví</h2>
          <p className="mt-1 text-sm text-slate-500">Số tiền sẽ được cộng vào số dư và ghi nhận là khoản thu.</p>
          {depositError && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{depositError}</p>}
          <label className="label mt-5">Ví nhận tiền
            <select className="input mt-1" value={depositForm.walletId} onChange={(event) => setDepositForm({ ...depositForm, walletId: event.target.value })} required>
              <option value="">Chọn ví</option>
              {items.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name} · {wallet.currency} · {money(wallet.balance, wallet.currency)}</option>)}
            </select>
          </label>
          <label className="label mt-4">Số tiền nạp
            <input className="input mt-1" type="number" min="0.01" step="0.01" value={depositForm.amount} onChange={(event) => setDepositForm({ ...depositForm, amount: event.target.value })} required/>
          </label>
          <label className="label mt-4">Ghi chú
            <input className="input mt-1" maxLength="500" value={depositForm.note} onChange={(event) => setDepositForm({ ...depositForm, note: event.target.value })}/>
          </label>
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setDepositOpen(false)} disabled={depositing}>Hủy</button>
            <button className="btn-primary" disabled={depositing || !depositForm.walletId || !Number.isFinite(Number(depositForm.amount)) || Number(depositForm.amount) <= 0}>
              {depositing ? 'Đang nạp…' : 'Xác nhận nạp tiền'}
            </button>
          </div>
        </form>
      </div>}
      {open && (
        <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950/40 p-4">
          <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-6">
            <h2 className="font-bold">{editingId ? 'Sửa ví' : 'Tạo ví mới'}</h2>
            <div className="mt-5"><label className="label">Tên ví</label><input className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required/></div>
            <div className="mt-4"><label className="label">Loại ví</label><select className="input" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value, name: event.target.value === 'cash' ? form.name : '' })}><option value="cash">Tiền mặt</option><option value="bank">Ngân hàng</option><option value="ewallet">Ví điện tử</option></select></div>
            {providerOptions.length > 0 && <div className="mt-4"><label className="label">{form.type === 'bank' ? 'Chọn ngân hàng' : 'Chọn ứng dụng ví điện tử'}</label><select className="input" value={selectedProvider} onChange={(event) => selectProvider(event.target.value)}><option value="other">Khác / nhập tên thủ công</option>{providerOptions.map((provider) => <option key={provider} value={provider}>{provider}</option>)}</select>{selectedProvider === 'other' && <input className="input mt-2" placeholder={form.type === 'bank' ? 'Ví dụ: Ngân hàng riêng' : 'Ví dụ: Ví điện tử khác'} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required/>}</div>}
            {!editingId && <div className="mt-4"><label className="label">Số dư ban đầu</label><input className="input" type="number" step="0.01" value={form.balance} onChange={(event) => setForm({ ...form, balance: Number(event.target.value) })}/></div>}
            <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={closeForm} className="btn-secondary">Hủy</button><button className="btn-primary">{editingId ? 'Lưu thay đổi' : 'Tạo ví'}</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
