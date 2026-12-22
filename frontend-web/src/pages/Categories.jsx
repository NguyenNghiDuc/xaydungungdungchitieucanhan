import { useEffect, useState } from 'react';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import '../styles/Categories.css';

const blank = { name: '', type: 'expense', icon: 'category', color: '#10b981' };

export default function Categories() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const load = () => api.get('/categories').then(({ data }) => setItems(data)).catch((error) => setMessage(error.response?.data?.message || 'Không thể tải danh mục'));
  useEffect(() => { load(); }, []);

  const submit = async (event) => {
    event.preventDefault();
    try {
      if (editingId) await api.put(`/categories/${editingId}`, { name: form.name, icon: form.icon, color: form.color });
      else await api.post('/categories', form);
      setOpen(false); setEditingId(null); setForm(blank);
      setMessage(editingId ? 'Đã cập nhật danh mục' : 'Đã tạo danh mục');
      await load();
    } catch (error) { setMessage(error.response?.data?.message || 'Không thể lưu danh mục'); }
  };
  const edit = (item) => { setEditingId(item.id); setForm({ name: item.name, type: item.type, icon: item.icon, color: item.color }); setOpen(true); };
  const remove = async (id) => {
    if (!confirm('Xóa danh mục? Giao dịch hiện có vẫn được giữ lại nhưng sẽ không còn danh mục.')) return;
    try { await api.delete(`/categories/${id}`); setMessage('Đã xóa danh mục'); await load(); }
    catch (error) { setMessage(error.response?.data?.message || 'Không thể xóa danh mục'); }
  };
  const close = () => { setOpen(false); setEditingId(null); setForm(blank); };

  return <div>
    <div className="flex items-center justify-between"><div><p className="text-sm text-slate-500">Tùy chỉnh phân loại</p><h1 className="mt-1 text-2xl font-bold">Danh mục</h1></div><button onClick={() => setOpen(true)} className="btn-primary"><Plus size={18}/>Thêm danh mục</button></div>
    {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    <div className="mt-5 grid gap-5 md:grid-cols-2">
      {['expense','income'].map((type) => <section className="card" key={type}><h2 className="font-bold">{type === 'expense' ? 'Chi tiêu' : 'Thu nhập'}</h2><div className="mt-3 divide-y">{items.filter((item) => item.type === type).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 py-3"><div className="flex items-center gap-3"><span className="h-4 w-4 rounded-full" style={{ backgroundColor: item.color }}/><div><p className="font-medium">{item.name}</p><p className="text-xs text-slate-400">{item.isDefault ? 'Mặc định' : 'Tùy chỉnh'} · {item.icon}</p></div></div><div className="shrink-0"><button onClick={() => edit(item)} className="mr-3 text-slate-400 hover:text-emerald-600" aria-label="Sửa danh mục"><Edit2 size={17}/></button><button onClick={() => remove(item.id)} className="text-slate-400 hover:text-red-500" aria-label="Xóa danh mục"><Trash2 size={17}/></button></div></div>)}</div></section>)}
    </div>
    {open && <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950/40 p-4"><form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-6"><h2 className="font-bold">{editingId ? 'Sửa danh mục' : 'Tạo danh mục'}</h2><div className="mt-4"><label className="label">Tên</label><input className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} maxLength={80} required/></div>{!editingId && <div className="mt-4"><label className="label">Loại</label><select className="input" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}><option value="expense">Chi tiêu</option><option value="income">Thu nhập</option></select></div>}<div className="mt-4"><label className="label">Icon (tên)</label><input className="input" value={form.icon} onChange={(event) => setForm({ ...form, icon: event.target.value })}/></div><div className="mt-4"><label className="label">Màu</label><input className="h-11 w-full rounded-lg border p-1" type="color" value={form.color} onChange={(event) => setForm({ ...form, color: event.target.value })}/></div><div className="mt-6 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={close}>Hủy</button><button className="btn-primary">Lưu</button></div></form></div>}
  </div>;
}
