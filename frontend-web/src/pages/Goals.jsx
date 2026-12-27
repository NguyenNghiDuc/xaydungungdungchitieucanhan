import { usePrivateMoney } from '../contexts/Privacy';
import { useEffect, useState } from 'react';
import { Plus, Trash2, Target, CalendarClock, AlertTriangle, CheckCircle2, History, Undo2, Pencil } from 'lucide-react';
import { api } from '../services/api';
import '../styles/Goals.css';

const formatMoney = (value) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value || 0);
const empty = { name: '', targetAmount: '', deadline: '' };

export default function Goals() {
  const money = usePrivateMoney(formatMoney);
  const [items, setItems] = useState([]);
  const [wallets, setWallets] = useState([]);
  const [walletId, setWalletId] = useState('');
  const [history, setHistory] = useState({});
  const [form, setForm] = useState(empty);
  const [contributions, setContributions] = useState({});
  const [open, setOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState(null);
  const [message, setMessage] = useState('');
  const load = async () => { try { const [{ data: goals }, { data: walletItems }] = await Promise.all([api.get('/goals'), api.get('/wallets')]); setItems(goals); setWallets(walletItems); setWalletId((current) => current || walletItems[0]?.id || ''); } catch (error) { setMessage(error.response?.data?.message || 'Không thể tải mục tiêu'); } };
  useEffect(() => { load(); }, []);
  const submit = async (event) => {
    event.preventDefault();
    const payload = { ...form, targetAmount: Number(form.targetAmount), deadline: form.deadline ? new Date(form.deadline + 'T23:59:59').toISOString() : null };
    try {
      if (editingGoal) {
        await api.put('/goals/' + editingGoal.id, payload);
        setMessage('Đã cập nhật mục tiêu tiết kiệm');
      } else {
        await api.post('/goals', payload);
        setMessage('Đã tạo mục tiêu tiết kiệm');
      }
      setForm(empty); setEditingGoal(null); setOpen(false); await load();
    } catch (error) { setMessage(error.response?.data?.message || (editingGoal ? 'Không thể cập nhật mục tiêu' : 'Không thể tạo mục tiêu')); }
  };
  const edit = (goal) => {
    setEditingGoal(goal);
    setForm({ name: goal.name, targetAmount: String(goal.targetAmount), deadline: goal.deadline ? new Date(goal.deadline).toISOString().slice(0, 10) : '' });
    setOpen(true);
  };
  const contribute = async (goal) => {
    const value = Number(contributions[goal.id]);
    if (!value) return;
    try {
      if (!walletId) { setMessage('Vui lòng chọn ví để đóng góp'); return; }
      await api.post(`/goals/${goal.id}/contributions`, { amount: value, walletId });
      setContributions({ ...contributions, [goal.id]: '' });
      setMessage('Đã cập nhật số tiền tiết kiệm'); await load();
    } catch (error) { setMessage(error.response?.data?.message || 'Không thể cập nhật mục tiêu'); }
  };
  const toggleHistory = async (id) => { if (history[id]) { setHistory((current) => ({ ...current, [id]: null })); return; } try { const { data } = await api.get(`/goals/${id}/contributions`); setHistory((current) => ({ ...current, [id]: data })); } catch (error) { setMessage(error.response?.data?.message || 'Không thể tải lịch sử đóng góp'); } };
  const reverseContribution = async (goalId, contributionId) => { if (!confirm('Hoàn tác khoản đóng góp này? Tiền sẽ được hoàn lại ví đã dùng.')) return; try { await api.delete(`/goals/${goalId}/contributions/${contributionId}`); setMessage('Đã hoàn tác đóng góp và hoàn tiền về ví'); setHistory((current) => ({ ...current, [goalId]: null })); await load(); } catch (error) { setMessage(error.response?.data?.message || 'Không thể hoàn tác đóng góp'); } };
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
      <div className="flex items-start justify-between"><div><h2 className="font-bold">{goal.name}</h2><p className="mt-1 text-sm text-slate-500">{goal.deadline ? `Hạn ${new Date(goal.deadline).toLocaleDateString('vi-VN')}` : 'Không đặt thời hạn'}</p></div><div className="flex items-center gap-3">{goal.challengeDays ? <span className="text-xs font-semibold">Thử thách {goal.challengeDays} ngày</span> : <button type="button" onClick={() => edit(goal)} className="text-slate-400 hover:text-emerald-600" aria-label="Chỉnh sửa mục tiêu"><Pencil size={18}/></button>}<button onClick={() => remove(goal.id)} className="text-slate-400 hover:text-red-500" aria-label="Xóa mục tiêu"><Trash2 size={18}/></button></div></div>
      <div className="mt-5 flex justify-between text-sm"><b>{money(goal.savedAmount)}</b><span className="text-slate-500">/ {money(goal.targetAmount)} · {Math.round(goal.progress)}%</span></div>
      <div className="mt-2 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${goal.progress}%` }}/></div>
      {goal.status === 'active' && !(goal.challengeDays && new Date(goal.deadline) < new Date()) && <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"><input className="input" type="number" min="0.01" step="0.01" placeholder="Số tiền đóng góp" value={contributions[goal.id] || ''} onChange={(event) => setContributions({ ...contributions, [goal.id]: event.target.value })}/><select className="input" value={walletId} onChange={(event) => setWalletId(event.target.value)} required><option value="">Chọn ví</option>{wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name} · {wallet.currency} · {money(wallet.balance)}</option>)}</select><button className="btn-primary shrink-0" onClick={() => contribute(goal)} disabled={!walletId}>Ghi nhận</button></div>}
      <div className="mt-3"><button type="button" className="btn-secondary text-sm" onClick={() => toggleHistory(goal.id)}><History size={16}/>{history[goal.id] ? 'Ẩn lịch sử' : 'Lịch sử đóng góp'}</button>{history[goal.id] && <div className="mt-3 space-y-2">{history[goal.id].length ? history[goal.id].map((item) => <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-sm"><div><p className="font-semibold">{money(item.amount)}</p><p className="text-xs text-slate-500">{new Date(item.createdAt).toLocaleString('vi-VN')} · {item.wallet?.name || 'Ví không còn tồn tại'}</p>{item.note && <p className="mt-1 text-xs text-slate-500">{item.note}</p>}</div>{item.canReverse && <button type="button" className="text-amber-700 hover:text-amber-900" onClick={() => reverseContribution(goal.id, item.id)} aria-label="Hoàn tác đóng góp"><Undo2 size={18}/></button>}</div>) : <p className="text-sm text-slate-500">Chưa có khoản đóng góp nào.</p>}</div>}</div>
      {goal.status === 'active' && goal.deadline && <div className="mt-4 rounded-xl bg-slate-50 p-3"><div className="grid grid-cols-2 gap-3"><div><p className="text-xs text-slate-500">Cần mỗi ngày</p><p className="mt-1 text-sm font-semibold">{money(goal.dailyRequired || 0)}</p></div><div><p className="text-xs text-slate-500">Cần mỗi tháng</p><p className="mt-1 text-sm font-semibold">{money(goal.monthlyRequired || 0)}</p></div></div><p className="mt-2 text-xs text-slate-500">Còn {goal.daysRemaining} ngày · Đã tiết kiệm {money(goal.recentSaved)} trong 30 ngày gần nhất.</p>{goal.atRisk ? <p className="mt-2 flex items-start gap-2 text-xs font-medium text-amber-700"><AlertTriangle size={15} className="shrink-0"/>Có nguy cơ không kịp hạn. Với tốc độ hiện tại, dự kiến đạt {money(goal.projectedByDeadline)}.</p> : <p className="mt-2 flex items-start gap-2 text-xs font-medium text-emerald-700"><CheckCircle2 size={15} className="shrink-0"/>Tiến độ hiện tại đang đủ để hướng tới hạn hoàn thành.</p>}</div>}
      {goal.status === 'completed' && <p className="mt-3 text-sm font-medium text-emerald-600">Đã hoàn thành mục tiêu!</p>}
    </article>)}{!items.length && <div className="card col-span-full py-12 text-center text-sm text-slate-400">Bạn chưa tạo mục tiêu tiết kiệm.</div>}</div>
    {open && <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950/40 p-4"><form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-6"><h2 className="font-bold">{editingGoal ? 'Chỉnh sửa mục tiêu' : 'Mục tiêu mới'}</h2><label className="label mt-4">Tên mục tiêu</label><input className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required/><label className="label mt-4">Số tiền mục tiêu</label><input className="input" type="number" min="0.01" step="0.01" value={form.targetAmount} onChange={(event) => setForm({ ...form, targetAmount: event.target.value })} required/><label className="label mt-4">Hạn hoàn thành</label><input className="input" type="date" value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })}/><div className="mt-6 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => { setOpen(false); setEditingGoal(null); setForm(empty); }}>Hủy</button><button className="btn-primary">{editingGoal ? 'Lưu thay đổi' : 'Tạo'}</button></div></form></div>}
  </div>;
}
