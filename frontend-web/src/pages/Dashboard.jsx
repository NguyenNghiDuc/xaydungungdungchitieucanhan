import { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, WalletCards, Plus } from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, BarChart, Bar, XAxis, YAxis } from 'recharts';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

const money = (value) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value || 0);
export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/dashboard').then(({ data }) => setData(data)).catch((e) => setError(e.response?.data?.message || 'Không thể tải dữ liệu')); }, []);
  if (error) return <div className="rounded-xl bg-red-50 p-4 text-red-600">{error}</div>;
  if (!data) return <div className="text-slate-500">Đang tải dashboard...</div>;
  const cards = [
    ['Tổng số dư', data.balance, WalletCards, 'emerald'],
    ['Thu nhập tháng này', data.income, ArrowDownLeft, 'blue'],
    ['Chi tiêu tháng này', data.expense, ArrowUpRight, 'rose']
  ];
  return (
    <div>
      <div className="flex items-end justify-between gap-3"><div><p className="text-sm text-slate-500">Tổng quan tài chính</p><h1 className="mt-1 text-2xl font-bold">Xin chào, {user?.name}</h1></div><a href="/transactions" className="btn-primary shrink-0"><Plus size={18}/>Thêm giao dịch</a></div>
      <div className="mt-6 grid gap-4 md:grid-cols-3">{cards.map(([title, value, Icon, color]) => <div className="card" key={title}><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">{title}</p><div className={`grid h-10 w-10 place-items-center rounded-xl ${color === 'emerald' ? 'bg-emerald-50 text-emerald-600' : color === 'blue' ? 'bg-blue-50 text-blue-600' : 'bg-rose-50 text-rose-600'}`}><Icon size={20}/></div></div><p className="mt-4 text-2xl font-bold">{money(value)}</p></div>)}</div>
      <div className="mt-5 grid gap-5 lg:grid-cols-5">
        <div className="card lg:col-span-2"><h2 className="font-bold">Chi tiêu theo danh mục</h2><div className="mt-3 h-64">{data.byCategory.length ? <ResponsiveContainer><PieChart><Pie data={data.byCategory} dataKey="amount" nameKey="name" innerRadius={58} outerRadius={86}>{data.byCategory.map((entry, i) => <Cell key={i} fill={entry.color}/>)}</Pie><Tooltip formatter={(v) => money(v)}/></PieChart></ResponsiveContainer> : <p className="grid h-full place-items-center text-sm text-slate-400">Chưa có chi tiêu</p>}</div></div>
        <div className="card lg:col-span-3"><h2 className="font-bold">Tỷ lệ thu chi</h2><div className="mt-3 h-64"><ResponsiveContainer><BarChart data={[{ name:'Tháng này', Thu:data.income, Chi:data.expense }]}><XAxis dataKey="name"/><YAxis/><Tooltip formatter={(v)=>money(v)}/><Bar dataKey="Thu" fill="#10b981" radius={[8,8,0,0]}/><Bar dataKey="Chi" fill="#fb7185" radius={[8,8,0,0]}/></BarChart></ResponsiveContainer></div></div>
      </div>
      <div className="card mt-5"><h2 className="font-bold">Giao dịch gần đây</h2><div className="mt-3 divide-y">{data.recent.map((t) => <div key={t.id} className="flex items-center justify-between py-3"><div><p className="font-medium">{t.merchant || t.note || t.category?.name || 'Giao dịch'}</p><p className="text-xs text-slate-400">{new Date(t.date).toLocaleDateString('vi-VN')} · {t.category?.name || 'Chưa phân loại'}</p></div><span className={`font-bold ${t.type === 'income' ? 'text-emerald-600' : 'text-rose-500'}`}>{t.type === 'income' ? '+' : '-'}{money(t.amount)}</span></div>)}</div></div>
    </div>
  );
}
