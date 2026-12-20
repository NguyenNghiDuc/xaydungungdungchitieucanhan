import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LayoutDashboard, WalletCards, ArrowLeftRight, PiggyBank, Bot, LogOut, User, Tags, Goal, HandCoins, Bell, FileChartColumn, Settings as SettingsIcon, Shield, CalendarDays, Users, Repeat, Landmark } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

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
export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const doLogout = () => { logout(); navigate('/login'); };
  return (
    <div className="min-h-screen lg:flex">
      <aside className="border-b border-slate-100 bg-white px-4 py-3 lg:w-64 lg:border-b-0 lg:border-r lg:px-5 lg:py-6">
        <div className="flex items-center justify-between">
          <button className="flex items-center gap-2 text-xl font-bold text-emerald-700" onClick={() => navigate('/dashboard')}><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600 text-white">S</span>SafeSpend</button>
        </div>
        <nav className="mt-3 flex gap-2 overflow-x-auto lg:mt-8 lg:flex-col">
          {links.map(([to, Icon, label]) => <NavLink key={to} to={to} className={({ isActive }) => `flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${isActive ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 hover:bg-slate-50'}`}><Icon size={19}/>{label}</NavLink>)}
          {user?.role === 'admin' && <NavLink to="/admin" className={({ isActive }) => `flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${isActive ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 hover:bg-slate-50'}`}><Shield size={19}/>Quản trị</NavLink>}
        </nav>
        <div className="mt-4 flex items-center justify-between border-t pt-4 lg:mt-6 lg:block">
          <div className="flex items-center gap-3 px-2"><div className="grid h-9 w-9 place-items-center rounded-full bg-slate-100"><User size={18}/></div><div className="min-w-0"><p className="truncate text-sm font-semibold">{user?.name}</p><p className="truncate text-xs text-slate-400">{user?.email}</p></div></div>
          <button onClick={doLogout} className="flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-500 hover:bg-red-50 hover:text-red-600 lg:mt-3 lg:w-full"><LogOut size={18}/><span className="hidden sm:inline">Đăng xuất</span></button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-7 lg:p-8"><Outlet /></main>
    </div>
  );
}
