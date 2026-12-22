import { useEffect, useState } from 'react';
import { Plus, Trash2, Target, CalendarClock, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { api } from '../services/api';
import '../styles/Goals.css';

const money = (value) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value || 0);
const empty = { name: '', targetAmount: '', deadline: '' };

export default function Goals() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(empty);
  const [contributions, setContributions] = useState({});
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const load = () => api.get('/goals').then(({ data }) => setItems(data)).catch((error) => setMessage(error.response?.data?.message || 'Không thể tải mục tiêu'));
  useEffect(() => { load(); }, []);
  const submit = async (event) => {
    event.preventDefault();
    try {
      await api.post('/goals', { ...form, targetAmount: Number(form.targetAmount), deadline: form.deadline ? new Date(`${form.deadline}T23:59:59`).toISOString() : null });
      setForm(empty); setOpen(false); setMessage('Đã tạo mục tiêu tiết kiệm'); await load();
    } catch (error) { setMessage(error.response?.data?.message || 'Không thể tạo mục tiêu'); }
  };
  const contribute = async (goal) => {
    const value = Number(contributions[goal.id]);
    if (!value) return;
    try {
      await api.post(`/goals/${goal.id}/contributions`, { amount: value });
      setContributions({ ...contributions, [goal.id]: '' });
      setMessage('Đã cập nhật số tiền tiết kiệm'); await load();
    } catch (error) { setMessage(error.response?.data?.message || 'Không thể cập nhật mục tiêu'); }
  };
  const remove = async (id) => {
    if (!confirm('Xóa mục tiêu và lịch sử đóng góp?')) return;
    try { await api.delete(`/goals/${id}`); setMessage('Đã xóa mục tiêu'); await load(); }
    catch (error) { setMessage(error.response?.data?.message || 'Không thể xóa mục tiêu'); }
  };
  const activeGoals = items.filter((goal) => goal.status === 'active');
  const totalSaved = activeGoals.reduce((sum, goal) => sum + Number(goal.savedAmount), 0);
  const monthlyRequired = activeGoals.reduce((sum, goal) => sum + (Number(goal.monthlyRequired) || 0), 0);
  const atRiskCount = activeGoals.filter((goal) => goal.atRisk).length;
  return <div>
    <div className="flex items-center justify-between gap-3"><div><p className="text-sm text-slate-500">Theo dõi tiến độ tiết kiệm</p><h1 className="mt-1 text-2xl font-bold">Mục tiêu tiết kiệm</h1></div><button onClick={() => setOpen(true)} className="btn-primary shrink-0"><Plus size={18}/>Tạo mục tiêu</button></div>
    <div className="mt-5 grid gap-3 sm:grid-cols-3">
      <div className="card"><div className="flex items-center gap-2 text-sm text-slate-500"><Target size={17}/>Tổng đã tiết kiệm</div><p className="mt-2 text-xl font-bold">{money(totalSaved)}</p><p className="mt-1 text-xs text-slate-400">{activeGoals.length} mục tiêu đang thực hiện</p></div>
      <div className="card"><div className="flex items-center gap-2 text-sm text-slate-500"><CalendarClock size={17}/>Cần mỗi tháng</div><p className="mt-2 text-xl font-bold">{money(monthlyRequired)}</p><p className="mt-1 text-xs text-slate-400">Tổng mức cần để kịp hạn đã đặt</p></div>
      <div className="card"><div className="flex items-center gap-2 text-sm text-slate-500"><AlertTriangle size={17}/>Có nguy cơ trễ hạn</div><p className={`mt-2 text-xl font-bold ${atRiskCount ? 'text-amber-600' : 'text-emerald-600'}`}>{atRiskCount}</p><p className="mt-1 text-xs text-slate-400">Dựa trên tốc độ tiết kiệm 30 ngày gần nhất</p></div>
    </div>
    {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    <div className="mt-5 grid gap-4 md:grid-cols-2">{items.map((goal) => <article key={goal.id} className="card">
      <div className="flex items-start justify-between"><div><h2 className="font-bold">{goal.name}</h2><p className="mt-1 text-sm text-slate-500">{goal.deadline ? `Hạn ${new Date(goal.deadline).toLocaleDateString('vi-VN')}` : 'Không đặt thời hạn'}</p></div><button onClick={() => remove(goal.id)} className="text-slate-400 hover:text-red-500" aria-label="Xóa mục tiêu"><Trash2 size={18}/></button></div>
      <div className="mt-5 flex justify-between text-sm"><b>{money(goal.savedAmount)}</b><span className="text-slate-500">/ {money(goal.targetAmount)} · {Math.round(goal.progress)}%</span></div>
      <div className="mt-2 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${goal.progress}%` }}/></div>
      {goal.status !== 'completed' && <div className="mt-4 flex gap-2"><input className="input" type="number" min="0.01" step="0.01" placeholder="Số tiền tiết kiệm thêm" value={contributions[goal.id] || ''} onChange={(event) => setContributions({ ...contributions, [goal.id]: event.target.value })}/><button className="btn-primary shrink-0" onClick={() => contribute(goal)}>Ghi nhận</button></div>}
      {goal.status === 'active' && goal.deadline && <div className="mt-4 rounded-xl bg-slate-50 p-3"><div className="grid grid-cols-2 gap-3"><div><p className="text-xs text-slate-500">Cần mỗi ngày</p><p className="mt-1 text-sm font-semibold">{money(goal.dailyRequired || 0)}</p></div><div><p className="text-xs text-slate-500">Cần mỗi tháng</p><p className="mt-1 text-sm font-semibold">{money(goal.monthlyRequired || 0)}</p></div></div><p className="mt-2 text-xs text-slate-500">Còn {goal.daysRemaining} ngày · Đã tiết kiệm {money(goal.recentSaved)} trong 30 ngày gần nhất.</p>{goal.atRisk ? <p className="mt-2 flex items-start gap-2 text-xs font-medium text-amber-700"><AlertTriangle size={15} className="shrink-0"/>Có nguy cơ không kịp hạn. Với tốc độ hiện tại, dự kiến đạt {money(goal.projectedByDeadline)}.</p> : <p className="mt-2 flex items-start gap-2 text-xs font-medium text-emerald-700"><CheckCircle2 size={15} className="shrink-0"/>Tiến độ hiện tại đang đủ để hướng tới hạn hoàn thành.</p>}</div>}
      {goal.status === 'completed' && <p className="mt-3 text-sm font-medium text-emerald-600">Đã hoàn thành mục tiêu!</p>}
    </article>)}{!items.length && <div className="card col-span-full py-12 text-center text-sm text-slate-400">Bạn chưa tạo mục tiêu tiết kiệm.</div>}</div>
    {open && <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950/40 p-4"><form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-6"><h2 className="font-bold">Mục tiêu mới</h2><label className="label mt-4">Tên mục tiêu</label><input className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required/><label className="label mt-4">Số tiền mục tiêu</label><input className="input" type="number" min="0.01" step="0.01" value={form.targetAmount} onChange={(event) => setForm({ ...form, targetAmount: event.target.value })} required/><label className="label mt-4">Hạn hoàn thành</label><input className="input" type="date" value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })}/><div className="mt-6 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Hủy</button><button className="btn-primary">Tạo</button></div></form></div>}
  </div>;
}
