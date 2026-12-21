import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LayoutDashboard, WalletCards, ArrowLeftRight, PiggyBank, Bot, LogOut, User, Tags, Goal, HandCoins, Bell, FileChartColumn, Settings as SettingsIcon, Shield, CalendarDays, Users, Repeat, Landmark } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import FloatingAIChat from '../components/FloatingAIChat';

const links = [
  ['/dashboard', LayoutDashboard, 'Tổng quan'],
  ['/transactions', ArrowLeftRight, 'Giao dịch'],
  ['/wallets', WalletCards, 'Ví tiền'],
  ['/transfers', ArrowLeftRight, 'Chuyển tiền'],
  ['/categories', Tags, 'Danh mục'],
  ['/budgets', PiggyBank, 'Ngân sách'],
  ['/goals', Goal, 'Mục tiêu'],
  ['/debts', HandCoins, 'Khoản nợ'],
  ['/recurring', Repeat, 'Định kỳ'],
  ['/groups', Users, 'Chi tiêu nhóm'],
  ['/calendar', CalendarDays, 'Lịch chi tiêu'],
  ['/assets', Landmark, 'Tài sản ròng'],
  ['/reports', FileChartColumn, 'Báo cáo'],
  ['/notifications', Bell, 'Thông báo'],
  ['/ai', Bot, 'Trợ lý AI'],
  ['/settings', SettingsIcon, 'Cài đặt']
];

function SidebarLink({ to, Icon, label }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) => `group relative flex shrink-0 items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium transition-all duration-200 lg:w-full ${isActive
        ? 'bg-white text-emerald-900 shadow-lg shadow-emerald-950/10'
        : 'text-emerald-50/75 hover:bg-white/10 hover:text-white'}`}
    >
      {({ isActive }) => (
        <>
          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors ${isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-white/10 text-emerald-100 group-hover:bg-white/15'}`}>
            <Icon size={18} strokeWidth={2.1} />
          </span>
          <span className="whitespace-nowrap">{label}</span>
          {isActive && <span className="ml-auto h-2 w-2 rounded-full bg-emerald-500" />}
        </>
      )}
    </NavLink>
  );
}

export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const doLogout = async () => { await logout(); navigate('/login'); };
  return (
    <div className="min-h-screen lg:flex">
      <aside className="relative z-10 flex flex-col bg-gradient-to-br from-[#064e3b] via-[#065f46] to-[#047857] px-4 py-4 text-white shadow-xl shadow-emerald-950/10 lg:sticky lg:top-0 lg:h-screen lg:w-[286px] lg:shrink-0 lg:overflow-y-auto lg:px-5 lg:py-6">
        <div className="flex items-center justify-between">
          <button className="flex items-center gap-3 rounded-xl text-left" onClick={() => navigate('/dashboard')}>
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white text-xl font-black text-emerald-700 shadow-md shadow-emerald-950/10">S</span>
            <span><span className="block text-xl font-extrabold tracking-tight">SafeSpend</span><span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-200">Personal finance</span></span>
          </button>
        </div>
        <div className="mb-2 mt-8 hidden px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-200/70 lg:block">Không gian làm việc</div>
        <nav className="mt-4 flex gap-2 overflow-x-auto pb-1 lg:mt-1 lg:flex-1 lg:flex-col lg:gap-1.5 lg:overflow-visible lg:pb-4">
          {links.map(([to, Icon, label]) => <SidebarLink key={to} to={to} Icon={Icon} label={label} />)}
          {user?.role === 'admin' && <div className="lg:mt-3 lg:border-t lg:border-white/15 lg:pt-3"><SidebarLink to="/admin" Icon={Shield} label="Quản trị hệ thống" /></div>}
        </nav>
        <div className="mt-4 flex shrink-0 items-center justify-between gap-2 rounded-2xl border border-white/10 bg-emerald-950/20 p-3 lg:mt-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-200 to-amber-400 text-sm font-bold text-emerald-950 shadow-inner"><User size={18}/></div>
            <div className="min-w-0"><p className="truncate text-sm font-semibold text-white">{user?.name || 'Người dùng'}</p><p className="truncate text-xs text-emerald-200/75">{user?.email}</p></div>
          </div>
          <button onClick={doLogout} title="Đăng xuất" aria-label="Đăng xuất" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-emerald-100/80 transition hover:bg-rose-500/20 hover:text-rose-200"><LogOut size={18}/></button>
        </div>
        <p className="mt-3 hidden text-center text-[10px] text-emerald-200/50 lg:block">SafeSpend · Quản lý tài chính thông minh</p>
      </aside>
      <main className="min-w-0 flex-1 bg-[#f5f8f6] p-4 md:p-7 lg:p-8"><Outlet /></main>
      <FloatingAIChat />
    </div>
  );
}
