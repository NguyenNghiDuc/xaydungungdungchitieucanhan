import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LayoutDashboard, WalletCards, ArrowLeftRight, PiggyBank, Bot, LogOut, User, Tags, Goal, HandCoins, Bell, FileChartColumn, Settings as SettingsIcon, Shield, CalendarDays, Users, Repeat, Landmark, Menu, X, ChevronLeft, ChevronRight } from 'lucide-react';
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

function SidebarLink({ to, Icon, label, collapsed, onNavigate }) {
  return <NavLink to={to} onClick={onNavigate} title={collapsed ? label : undefined}
    className={({ isActive }) => `group relative flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 ${isActive ? 'bg-white text-emerald-950 shadow-sm' : 'text-emerald-50/75 hover:bg-white/10 hover:text-white'} `}>
    {({ isActive }) => <>
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl transition-colors ${isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-white/[0.07] text-emerald-100 group-hover:bg-white/15'}`}><Icon size={18} strokeWidth={2}/></span>
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!collapsed && isActive && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/>}
    </>}
  </NavLink>;
}

export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const doLogout = async () => { await logout(); navigate('/login'); };
  const closeMobile = () => setMobileOpen(false);
  return <div className="min-h-screen bg-[#f6f8f7] lg:flex">
    {mobileOpen && <button aria-label="Đóng menu" onClick={closeMobile} className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px] lg:hidden"/>}
    <aside className={`fixed inset-y-0 left-0 z-50 flex w-[286px] flex-col border-r border-white/10 bg-[#073f32] px-4 py-5 text-white shadow-2xl shadow-emerald-950/15 transition-all duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 lg:shadow-none ${collapsed ? 'lg:w-[88px]' : 'lg:w-[286px]'} ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
      <div className={`flex items-center ${collapsed ? 'lg:justify-center' : 'justify-between'}`}>
        <button className="flex min-w-0 items-center gap-3 rounded-xl text-left" onClick={() => {navigate('/dashboard');closeMobile();}}>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white text-xl font-black text-emerald-800 shadow-lg">S</span>
          {!collapsed && <span><span className="block text-xl font-extrabold tracking-tight">SafeSpend</span><span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-200/70">Personal finance</span></span>}
        </button>
        <button onClick={() => setCollapsed(v => !v)} aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'} className="hidden h-9 w-9 place-items-center rounded-xl text-emerald-100/70 hover:bg-white/10 lg:grid">{collapsed ? <ChevronRight size={18}/> : <ChevronLeft size={18}/>}</button>
        <button onClick={closeMobile} aria-label="Đóng menu" className="grid h-9 w-9 place-items-center rounded-xl text-emerald-100 hover:bg-white/10 lg:hidden"><X size={19}/></button>
      </div>
      <div className={`mb-2 mt-8 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-200/50 ${collapsed ? 'lg:hidden' : ''}`}>Không gian làm việc</div>
      <nav className="mt-2 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-4">
        {links.map(([to, Icon, label]) => <SidebarLink key={to} to={to} Icon={Icon} label={label} collapsed={collapsed} onNavigate={closeMobile}/>)}
        {user?.role === 'admin' && <div className="mt-3 border-t border-white/10 pt-3"><SidebarLink to="/admin" Icon={Shield} label="Quản trị hệ thống" collapsed={collapsed} onNavigate={closeMobile}/></div>}
      </nav>
      <div className={`mt-3 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-3 ${collapsed ? 'lg:justify-center lg:px-1' : ''}`}>
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-800"><User size={18}/></div>
        {!collapsed && <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{user?.name || 'Người dùng'}</p><p className="truncate text-xs text-emerald-200/65">{user?.email}</p></div>}
        <button onClick={doLogout} title="Đăng xuất" aria-label="Đăng xuất" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-emerald-100/75 transition hover:bg-rose-500/20 hover:text-rose-200"><LogOut size={18}/></button>
      </div>
      {!collapsed && <p className="mt-3 text-center text-[10px] text-emerald-200/40">SafeSpend · Quản lý tài chính thông minh</p>}
    </aside>
    <div className="min-w-0 flex-1">
      <header className="sticky top-0 z-30 flex h-[68px] items-center justify-between border-b border-slate-200/70 bg-white/90 px-4 backdrop-blur-xl md:px-7 lg:hidden">
        <button onClick={() => setMobileOpen(true)} aria-label="Mở menu" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-700"><Menu size={20}/></button>
        <button onClick={() => navigate('/dashboard')} className="font-extrabold tracking-tight text-emerald-900">SafeSpend</button>
        <div className="h-10 w-10"/>
      </header>
      <main className="min-w-0 p-4 md:p-7 xl:p-9"><div className="mx-auto w-full max-w-[1600px]"><Outlet/></div></main>
    </div>
    <FloatingAIChat/>
  </div>;
}
