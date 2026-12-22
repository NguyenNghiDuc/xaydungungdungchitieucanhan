import { useEffect, useState } from 'react';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import '../styles/Budgets.css';

const money = (value) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value || 0);

export default function Budgets() {
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({ categoryId: '', amount: '', startDate: new Date().toISOString().slice(0, 10) });

  const load = async () => {
    try {
      const [budgets, categoryResponse] = await Promise.all([api.get('/budgets'), api.get('/categories')]);
      setItems(budgets.data);
      setCategories(categoryResponse.data.filter((category) => category.type === 'expense'));
    } catch (error) {
      setMessage(error.response?.data?.message || 'Không thể tải ngân sách');
    }
  };
  useEffect(() => { load(); }, []);

  const submit = async (event) => {
    event.preventDefault();
    try {
      if (editingId) {
        await api.put(`/budgets/${editingId}`, { amount: Number(form.amount) });
      } else {
        await api.post('/budgets', { ...form, amount: Number(form.amount) });
      }
      setOpen(false);
      setEditingId(null);
      setMessage(editingId ? 'Đã cập nhật ngân sách' : 'Đã tạo ngân sách');
      await load();
    } catch (error) {
      setMessage(error.response?.data?.message || 'Không thể lưu ngân sách');
    }
  };

  const remove = async (id) => {
    if (!confirm('Xóa ngân sách này?')) return;
    try {
      await api.delete(`/budgets/${id}`);
      setMessage('Đã xóa ngân sách');
      await load();
    } catch (error) {
      setMessage(error.response?.data?.message || 'Không thể xóa ngân sách');
    }
  };

  const closeForm = () => {
    setOpen(false);
    setEditingId(null);
    setForm({ categoryId: '', amount: '', startDate: new Date().toISOString().slice(0, 10) });
  };

  return (
    <div>
      <div className="flex justify-between">
        <div><p className="text-sm text-slate-500">Kiểm soát chi tiêu</p><h1 className="mt-1 text-2xl font-bold">Ngân sách</h1></div>
        <button onClick={() => setOpen(true)} className="btn-primary"><Plus size={18}/>Tạo ngân sách</button>
      </div>
      {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {items.map((budget) => {
          const percentage = Math.min(100, Math.round(budget.spent / budget.amount * 100));
          return (
            <div className="card" key={budget.id}>
              <div className="flex justify-between">
                <div><p className="font-bold">{budget.category.name}</p><p className="mt-1 text-sm text-slate-400">{percentage >= 100 ? 'Đã vượt ngân sách' : `Đã dùng ${percentage}%`}</p></div>
                <div><button onClick={() => { setEditingId(budget.id); setForm({ categoryId: budget.categoryId, amount: String(budget.amount), startDate: '' }); setOpen(true); }} className="mr-3 text-slate-400 hover:text-emerald-600" aria-label="Sửa ngân sách"><Edit2 size={17}/></button><button onClick={() => remove(budget.id)} className="text-slate-400 hover:text-red-500" aria-label="Xóa ngân sách"><Trash2 size={17}/></button></div>
              </div>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${percentage >= 100 ? 'bg-red-500' : percentage >= 80 ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${percentage}%` }}/></div>
              <div className="mt-3 flex justify-between text-sm"><b>{money(budget.spent)}</b><span className="text-slate-400">/{money(budget.amount)}</span></div>
            </div>
          );
        })}
        {!items.length && <div className="card col-span-full py-12 text-center text-sm text-slate-400">Chưa có ngân sách nào</div>}
      </div>
      {open && (
        <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950/40 p-4">
          <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-6">
            <h2 className="font-bold">{editingId ? 'Sửa ngân sách' : 'Tạo ngân sách'}</h2>
            {!editingId && <div className="mt-5"><label className="label">Danh mục</label><select className="input" value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })} required><option value="">Chọn danh mục</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></div>}
            <div className="mt-4"><label className="label">Hạn mức</label><input className="input" type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} required/></div>
            {!editingId && <div className="mt-4"><label className="label">Ngày bắt đầu</label><input className="input" type="date" value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} required/></div>}
            <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={closeForm} className="btn-secondary">Hủy</button><button className="btn-primary">{editingId ? 'Lưu thay đổi' : 'Tạo ngân sách'}</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
