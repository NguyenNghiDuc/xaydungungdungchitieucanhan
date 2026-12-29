import Onboarding from '../components/Onboarding';
import { usePrivateMoney } from '../contexts/Privacy';
import { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, WalletCards, Plus, TrendingUp, AlertTriangle, CalendarDays, Clock3, RefreshCw, Sparkles, SlidersHorizontal } from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, BarChart, Bar, XAxis, YAxis } from 'recharts';
import { api } from '../services/api';
import { useFinanceResource } from '../services/useFinanceResource';
import { defaultLayout } from '../utils/financePartFour';
import DashboardPreferences from '../components/DashboardPreferences';
import { useAuth } from '../contexts/AuthContext';
import '../styles/Dashboard.css';

import { formatWalletMoney } from '../utils/walletTransfer';
export default function Dashboard() {
  const money = usePrivateMoney(formatWalletMoney);
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [forecast, setForecast] = useState(null);
  const [cashflow, setCashflow] = useState(null);
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');
  const layoutResource = useFinanceResource('/dashboard/preferences');
  const [editingLayout, setEditingLayout] = useState(false);
  const layout = layoutResource.value || defaultLayout;
  const axisMoney = usePrivateMoney(value => new Intl.NumberFormat('vi-VN', { notation: 'compact' }).format(value));
  useEffect(() => {
    api.get('/dashboard').then(({ data }) => setData(data)).catch((e) => setError(e.response?.data?.message || 'Không thể tải dữ liệu'));
    api.get('/forecast').then(({ data }) => setForecast(data)).catch(() => {});
    api.get('/cashflow?days=30').then(({ data }) => setCashflow(data)).catch(() => {});
    api.get('/financial-health').then(({ data }) => setHealth(data)).catch(() => {});
  }, []);
  const reload = () => { setError(''); setData(null); api.get('/dashboard').then(({ data }) => setData(data)).catch((e) => setError(e.response?.data?.message || 'Không thể tải dữ liệu')); };
  if (error) return <div className="mx-auto max-w-2xl rounded-2xl border border-rose-100 bg-white p-8 text-center shadow-sm"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-600"><AlertTriangle size={22}/></div><h2 className="mt-4 text-lg font-bold text-slate-900">Chưa tải được tổng quan</h2><p className="mt-2 text-sm text-slate-500">{error}</p><button className="btn-secondary mt-5" onClick={reload}><RefreshCw size={16}/>Thử lại</button></div>;
  if (!data) return <div className="space-y-5" aria-label="Đang tải tổng quan"><div className="h-16 animate-pulse rounded-2xl bg-slate-200/70"/><div className="grid gap-4 md:grid-cols-3">{[1,2,3].map(i=><div key={i} className="h-32 animate-pulse rounded-2xl bg-white shadow-sm"/>)}</div><div className="h-64 animate-pulse rounded-2xl bg-white shadow-sm"/></div>;
  const cards = [
    ['Tổng số dư', data.balance, WalletCards, 'emerald'],
    ['Thu nhập tháng này', data.income, ArrowDownLeft, 'blue'],
    ['Chi tiêu tháng này', data.expense, ArrowUpRight, 'rose']
  ];
  const widgets = {
    health: health && <section className="card min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-sm text-slate-500">Đánh giá dựa trên dữ liệu đã ghi nhận</p><h2 className="mt-1 text-lg font-bold">Sức khỏe tài chính cá nhân</h2></div>
          <div className="flex items-baseline gap-1"><span className="text-3xl font-bold text-indigo-700">{health.score ?? '—'}</span><span className="text-sm text-slate-400">/100</span></div>
        </div>
        <p className="mt-2 text-xs text-slate-500">{health.rating === 'strong' ? 'Tài chính đang ở trạng thái tốt' : health.rating === 'stable' ? 'Tài chính tương đối ổn định' : health.rating === 'needs_attention' ? 'Một số chỉ số cần cải thiện' : health.rating === 'at_risk' ? 'Có một số rủi ro tài chính cần chú ý' : 'Chưa đủ dữ liệu để chấm điểm đáng tin cậy'} · {health.coverage.availableComponents}/{health.coverage.totalComponents} chỉ số có dữ liệu</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{health.components.map((item) => <div key={item.key} className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-medium text-slate-600">{item.label}</p><p className="mt-2 text-xl font-bold">{item.score === null ? '—' : item.score + '/100'}</p><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-indigo-500" style={{ width: (item.score ?? 0) + '%' }}/></div><p className="mt-2 text-xs text-slate-500">{item.value === null ? 'Chưa có dữ liệu' : item.value.toLocaleString('vi-VN') + ' ' + item.unit}</p></div>)}</div>
        {health.recommendations.length > 0 && <div className="mt-4 border-t pt-3"><h3 className="text-sm font-semibold">Gợi ý cải thiện</h3><ul className="mt-2 space-y-2">{health.recommendations.slice(0, 4).map((item, index) => <li key={index} className="flex gap-2 text-sm text-slate-600"><span className="font-semibold text-indigo-600">{index + 1}.</span>{item}</li>)}</ul></div>}
        <p className="mt-3 text-xs text-slate-400">Điểm số là chỉ báo tham khảo, tính từ 3 tháng hoàn chỉnh gần nhất và các ví VND. Thành phần thiếu dữ liệu được loại khỏi phép tính, không tự chấm 0 điểm.</p>
      </section>,
    forecast: forecast && <section className="card min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><TrendingUp size={19} className="text-indigo-600"/><h2 className="font-bold">Dự báo tài chính cuối tháng</h2></div><p className="mt-1 text-xs text-slate-500">Ước tính theo trung bình 3 tháng hoàn chỉnh trước đó · Còn {forecast.remainingDays} ngày</p></div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${forecast.confidence === 'high' ? 'bg-emerald-50 text-emerald-700' : forecast.confidence === 'medium' ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-700'}`}>{forecast.confidence === 'high' ? 'Độ tin cậy cao' : forecast.confidence === 'medium' ? 'Độ tin cậy vừa' : forecast.confidence === 'low' ? 'Dữ liệu còn ít' : 'Chưa đủ dữ liệu'}</span></div>
        <div className="mt-5 grid gap-4 sm:grid-cols-3"><div><p className="text-sm text-slate-500">Thu nhập dự kiến</p><p className="mt-1 text-lg font-bold text-emerald-600">{money(forecast.projected.income)}</p></div><div><p className="text-sm text-slate-500">Chi tiêu dự kiến</p><p className="mt-1 text-lg font-bold text-rose-600">{money(forecast.projected.expense)}</p></div><div><p className="text-sm text-slate-500">Số dư cuối tháng dự kiến</p><p className={`mt-1 text-lg font-bold ${forecast.projected.endingBalance < 0 ? 'text-rose-600' : 'text-indigo-700'}`}>{money(forecast.projected.endingBalance)}</p></div></div>
        {forecast.warnings.map((warning, index) => <p key={index} className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle size={17} className="mt-0.5 shrink-0"/>{warning}</p>)}
        {forecast.topCategories.length > 0 && <div className="mt-4 border-t pt-3"><p className="mb-2 text-sm font-semibold text-slate-700">Nhóm chi tiêu trung bình cao nhất (3 tháng)</p><div className="flex flex-wrap gap-2">{forecast.topCategories.map((category) => <span key={category.categoryId || category.name} className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{category.name}: <b>{money(category.averageMonthly)}/tháng</b></span>)}</div></div>}
        <p className="mt-3 text-xs text-slate-400">Đây là dự báo thống kê, không phải cam kết số dư thực tế. Dữ liệu lịch sử: {forecast.historyTransactions} giao dịch.</p>
      </section>,
    cashflow: cashflow && <section className="card min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><div className="flex items-center gap-2"><CalendarDays size={19} className="text-indigo-600"/><h2 className="font-bold">Dòng tiền 30 ngày tới</h2></div><p className="mt-1 text-xs text-slate-500">Tự động tổng hợp giao dịch định kỳ và khoản nợ đến hạn</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">{cashflow.events.length} khoản dự kiến</span></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Số dư hiện tại</p><p className="mt-1 font-bold">{money(cashflow.openingBalance)}</p></div><div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Tiền dự kiến vào</p><p className="mt-1 font-bold text-emerald-700">+{money(cashflow.projectedIncome)}</p></div><div className="rounded-xl bg-rose-50 p-3"><p className="text-xs text-rose-700">Tiền dự kiến ra</p><p className="mt-1 font-bold text-rose-700">-{money(cashflow.projectedExpense)}</p></div><div className="rounded-xl bg-indigo-50 p-3"><p className="text-xs text-indigo-700">Số dư cuối kỳ dự kiến</p><p className="mt-1 font-bold text-indigo-700">{money(cashflow.projectedEndingBalance)}</p></div></div>
        {cashflow.lowestProjectedBalance < 0 && <p className="mt-3 flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700"><AlertTriangle size={17} className="mt-0.5 shrink-0"/>Dự báo có ngày số dư âm. Số dư thấp nhất: {money(cashflow.lowestProjectedBalance)} vào {new Date(cashflow.lowestBalanceDate).toLocaleDateString("vi-VN")}.</p>}
        <div className="mt-4"><h3 className="mb-2 text-sm font-semibold">Các khoản sắp tới</h3>{cashflow.events.length ? <div className="divide-y">{cashflow.events.slice(0, 8).map((event) => <div key={event.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{event.title}</p><p className="mt-1 flex items-center gap-1 text-xs text-slate-400"><Clock3 size={12}/>{new Date(event.date).toLocaleDateString("vi-VN")} · {event.source === "debt" ? "Công nợ" : "Định kỳ"}{event.walletName ? " · " + event.walletName : ""}</p></div><span className={"shrink-0 text-sm font-semibold " + (event.direction === "in" ? "text-emerald-600" : "text-rose-600")}>{event.direction === "in" ? "+" : "-"}{money(event.amount)}</span></div>)}</div> : <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Chưa có giao dịch định kỳ hoặc khoản nợ đến hạn trong 30 ngày tới.</p>}</div>
        <p className="mt-3 text-xs text-slate-400">Dự báo chỉ tính các lịch định kỳ đang hoạt động và khoản nợ có ngày đến hạn. Các khoản chi tiêu bất thường chưa được đưa vào.</p>
      </section>,
    category: <section className="card min-w-0">
      <h2 className="text-lg font-bold">Chi tiêu theo danh mục</h2>
      <div className="mt-3 h-64 min-w-0">{data.byCategory.length ? <ResponsiveContainer width="100%" height="100%">
        {layout.categoryChart === 'bar' ? <BarChart data={data.byCategory.slice(0,8)} layout="vertical" margin={{left:0,right:12}}><XAxis type="number" tickFormatter={axisMoney}/><YAxis type="category" dataKey="name" width={75} tick={{fontSize:10}}/><Tooltip formatter={value => money(value)}/><Bar dataKey="amount" name="Chi tiêu" radius={[0,5,5,0]}>{data.byCategory.slice(0,8).map((entry,i) => <Cell key={i} fill={entry.color}/>)}</Bar></BarChart>
        : <PieChart><Pie data={data.byCategory} dataKey="amount" nameKey="name" innerRadius={58} outerRadius={86}>{data.byCategory.map((entry,i) => <Cell key={i} fill={entry.color}/>)}</Pie><Tooltip formatter={value => money(value)}/></PieChart>}
      </ResponsiveContainer> : <p className="grid h-full place-items-center text-sm text-slate-400">Chưa có chi tiêu</p>}</div>
      {layout.categoryChart === 'bar' && data.byCategory.length > 8 && <p className="text-xs text-slate-500">Hiển thị 8 danh mục chi tiêu lớn nhất.</p>}
    </section>,
    flow: <section className="card min-w-0">
      <h2 className="text-lg font-bold">Tỷ lệ thu chi</h2>
      <div className="mt-3 h-64 min-w-0"><ResponsiveContainer width="100%" height="100%">
        {layout.flowChart === 'horizontal' ? <BarChart data={[{name:'Thu',amount:data.income,color:'#10b981'},{name:'Chi',amount:data.expense,color:'#fb7185'}]} layout="vertical"><XAxis type="number" tickFormatter={axisMoney}/><YAxis type="category" dataKey="name" width={40}/><Tooltip formatter={value => money(value)}/><Bar dataKey="amount" name="Số tiền" radius={[0,8,8,0]}>{['#10b981','#fb7185'].map(color=><Cell key={color} fill={color}/>)}</Bar></BarChart>
        : <BarChart data={[{name:'Tháng này',Thu:data.income,Chi:data.expense}]}><XAxis dataKey="name"/><YAxis tickFormatter={axisMoney}/><Tooltip formatter={value=>money(value)}/><Bar dataKey="Thu" fill="#10b981" radius={[8,8,0,0]}/><Bar dataKey="Chi" fill="#fb7185" radius={[8,8,0,0]}/></BarChart>}
      </ResponsiveContainer></div>
    </section>,
    recent: <div className="card"><div className="flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Hoạt động mới nhất</p><h2 className="mt-1 text-lg font-bold text-slate-900">Giao dịch gần đây</h2></div><a href="/transactions" className="text-sm font-semibold text-emerald-700 hover:text-emerald-900">Xem tất cả →</a></div><div className="mt-3 divide-y divide-slate-100">{data.recent?.length ? data.recent.map((t) => <div key={t.id} className="flex items-center justify-between gap-3 py-3"><div className="flex min-w-0 items-center gap-3"><div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${t.type === 'income' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'}`}>{t.type === 'income' ? <ArrowDownLeft size={18}/> : <ArrowUpRight size={18}/>}</div><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{t.merchant || t.note || t.category?.name || 'Giao dịch'}</p><p className="mt-0.5 text-xs text-slate-400">{new Date(t.date).toLocaleDateString('vi-VN')} · {t.parts?.length ? t.parts.map(p => p.category?.name || 'Khác').join(' · ') : t.category?.name || 'Chưa phân loại'}</p></div></div><span className={`shrink-0 text-sm font-bold tabular-nums ${t.type === 'income' ? 'text-emerald-600' : 'text-rose-500'}`}>{t.type === 'income' ? '+' : '-'}{money(t.amount, t.wallet?.currency || 'VND')}</span></div>) : <p className="py-8 text-center text-sm text-slate-400">Chưa có giao dịch gần đây.</p>}</div></div>
  };
  const visibleWidgets = layout.widgets.filter(key => widgets[key]);
  const isChart = key => key === "category" || key === "flow";
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4"><div><div className="mb-2 inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800"><Sparkles size={13}/>Không gian tài chính của bạn</div><p className="text-sm font-medium text-slate-500">Tổng quan tài chính</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 md:text-3xl">Xin chào, {user?.name || 'bạn'} 👋</h1><p className="mt-1 text-sm text-slate-500">Theo dõi dòng tiền và những tiến bộ tài chính của bạn.</p></div><div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary" disabled={layoutResource.loading || !!layoutResource.error} onClick={() => setEditingLayout(true)}><SlidersHorizontal size={17}/>Tùy chỉnh</button><a href="/transactions" className="btn-primary shrink-0"><Plus size={18}/>Thêm giao dịch</a></div></div>
      {layoutResource.error && <p role="alert" className="text-sm text-rose-600">Chưa tải được bố cục đã lưu. <button className="underline" onClick={layoutResource.refresh}>Thử lại</button></p>}
      <div className="grid gap-4 md:grid-cols-3">{cards.map(([title, value, Icon, color]) => <div className="card" key={title}><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">{title}</p><div className={`grid h-10 w-10 place-items-center rounded-xl ${color === 'emerald' ? 'bg-emerald-50 text-emerald-600' : color === 'blue' ? 'bg-blue-50 text-blue-600' : 'bg-rose-50 text-rose-600'}`}><Icon size={20}/></div></div><p className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">{money(value)}</p><p className="mt-1 text-xs text-slate-400">Theo dữ liệu VND đã ghi nhận</p></div>)}</div>
      {(data.walletBalancesByCurrency || []).some((item) => item.currency !== 'VND') && <section className="card"><h2 className="text-sm font-semibold text-slate-700">Số dư ví ngoại tệ</h2><p className="mt-1 text-xs text-slate-500">Được hiển thị riêng, chưa quy đổi sang VND và không cộng vào tổng số dư.</p><div className="mt-3 flex flex-wrap gap-3">{data.walletBalancesByCurrency.filter((item) => item.currency !== 'VND').map((item) => <div key={item.currency} className="rounded-xl bg-slate-50 px-4 py-3"><p className="text-xs text-slate-500">{item.currency}</p><b>{money(item.balance, item.currency)}</b></div>)}</div></section>}
      <Onboarding/>
      <div className="dashboard-widget-grid">
        {visibleWidgets.map((key, index) => <div data-widget={key} key={key} className={'min-w-0 ' + (isChart(key) && (isChart(visibleWidgets[index-1]) || isChart(visibleWidgets[index+1])) ? '' : 'dashboard-widget-full')}>{widgets[key]}</div>)}
      </div>
      {!layout.widgets.length && <p className="card text-sm text-slate-500">Bạn đã ẩn tất cả tiện ích. Chọn Tùy chỉnh để thêm lại.</p>}
      {editingLayout && <DashboardPreferences initial={layout} onClose={() => setEditingLayout(false)} onSaved={data => { layoutResource.setValue(data); setEditingLayout(false); }}/>}
    </div>
  );
}
