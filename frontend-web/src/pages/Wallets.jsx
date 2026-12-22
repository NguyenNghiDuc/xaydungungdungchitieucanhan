import { useEffect, useState } from 'react';
import { Edit2, Plus, Trash2, WalletCards } from 'lucide-react';
import { api } from '../services/api';
import '../styles/Wallets.css';

const money = (value) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value || 0);
const emptyForm = { name: '', type: 'cash', balance: 0 };

export default function Wallets() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');

  const load = async () => {
    try {
      const { data } = await api.get('/wallets');
      setItems(data);
    } catch (error) {
      setMessage(error.response?.data?.message || 'Không thể tải danh sách ví');
    }
  };
  useEffect(() => { load(); }, []);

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
        <button onClick={() => setOpen(true)} className="btn-primary"><Plus size={18}/>Thêm ví</button>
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
