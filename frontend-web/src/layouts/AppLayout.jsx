import GlobalSearch from '../components/GlobalSearch';
import { Maintenance, Unavailable, useSite } from '../contexts/Site';
import { OfflineStatus } from '../pages/Offline';
import { PrivacyProvider, PrivacyToggle } from '../contexts/Privacy';
import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  House, Trophy, ListFilter, CloudOff, CalendarCheck, LayoutDashboard, WalletCards, ArrowLeftRight, PiggyBank, Bot, LogOut,
  User, Tags, Goal, HandCoins, Bell, FileChartColumn, Settings as SettingsIcon,
  Shield, CalendarDays, Users, Repeat, Landmark, Menu, X, ChevronLeft,
  ChevronRight, Sparkles, LifeBuoy, CreditCard, CalendarClock, Coins, ClipboardCheck, ChartNoAxesCombined, CalendarRange
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import FloatingAIChat from '../components/FloatingAIChat';

const navigationGroups = [
  {
    title: 'Không gian làm việc',
    items: [
      ['/dashboard', LayoutDashboard, 'Tổng quan'],
      ['/transactions', ArrowLeftRight, 'Giao dịch'],
      ['/wallets', WalletCards, 'Ví tiền'],
      ['/reconciliation', ClipboardCheck, 'Đối soát ví'],
      ['/transfers', ArrowLeftRight, 'Chuyển tiền'],
      ['/offline', CloudOff, 'Ngoại tuyến và cài đặt'],
    ],
  },
  {
    title: 'Quản lý tài chính',
    items: [
      ['/categories', Tags, 'Danh mục'],
      ['/rules', ListFilter, 'Quy tắc phân loại'],
      ['/budgets', PiggyBank, 'Ngân sách'],
      ['/goals', Goal, 'Mục tiêu'],
      ['/challenges', Trophy, 'Thử thách tiết kiệm'],
      ['/debts', HandCoins, 'Khoản nợ'],
      ['/installments', CalendarClock, 'Trả góp'],
      ['/cards', CreditCard, 'Thẻ tín dụng'],
      ['/assets', Landmark, 'Tài sản ròng'],
      ['/investments', ChartNoAxesCombined, 'Đầu tư'],
      ['/long-term-plans', CalendarRange, 'Kế hoạch dài hạn'],
    ],
  },
  {
    title: 'Kế hoạch & phân tích',
    items: [
      ['/recurring', Repeat, 'Chi tiêu định kỳ'],
      ['/subscriptions', CalendarCheck, 'Gói đăng ký'],
      ['/groups', Users, 'Chi tiêu nhóm'],
      ['/family', House, 'Ví gia đình'],
      ['/calendar', CalendarDays, 'Lịch chi tiêu'],
      ['/reports', FileChartColumn, 'Báo cáo'],
    ],
  },
  {
    title: 'Tiện ích',
    items: [
      ['/currency', Coins, 'Quy đổi ngoại tệ'],
      ['/notifications', Bell, 'Thông báo'],
      ['/ai', Bot, 'Trợ lý AI'],
      ['/support', LifeBuoy, 'Trung tâm hỗ trợ'],
      ['/settings', SettingsIcon, 'Cài đặt'],
    ],
  },
];

const searchPages=navigationGroups.flatMap(group=>group.items.map(([path,_icon,title])=>({path,title})) );

function SidebarLink({ to, Icon, label, collapsed, onNavigate }) {
  return (
    <NavLink
      to={to}
      onClick={onNavigate}
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        `safespend-nav-link group relative flex h-[46px] shrink-0 items-center gap-3 rounded-xl px-2.5 text-[14px] font-semibold tracking-[-0.01em] transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 ${isActive
          ? 'is-active bg-[#f5fbf7] text-[#064b38] shadow-[0_4px_14px_rgba(0,0,0,0.10)]'
          : 'text-emerald-50/75 hover:bg-white/[0.085] hover:text-white'}`
      }
    >
      {({ isActive }) => (
        <>
          <span className={`grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] transition-colors ${isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-white/[0.075] text-emerald-100/85 group-hover:bg-white/[0.13] group-hover:text-white'}`}>
            <Icon size={18} strokeWidth={2} />
          </span>
          {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
          {!collapsed && isActive && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />}
        </>
      )}
    </NavLink>
  );
}

export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { site, enabled, error, refresh } = useSite();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const doLogout = async () => { await logout(); navigate('/login'); };
  const closeMobile = () => setMobileOpen(false);

  if (!site && error) return <main className="mx-auto mt-16 max-w-lg space-y-4 p-5">
    <p role="alert">Chưa tải được trạng thái website.</p>
    <button className="btn-primary" onClick={refresh}>Thử lại</button>
  </main>;
  if (!site) return <div role="status" className="grid min-h-screen place-items-center">Đang tải…</div>;
  if (site.maintenance && user.role !== 'admin') return <Maintenance logout={doLogout}/>;
  if (/^\/admin(?:\/|$)/i.test(pathname) && user.role === 'admin') {
    return <PrivacyProvider key={user.id} userId={user.id}>
      {enabled('/offline') && <OfflineStatus userId={user.id} />}
      <Outlet />
    </PrivacyProvider>;
  }
  return (
    <PrivacyProvider key={user.id} userId={user.id}>
    <div className="min-h-screen bg-[#f6f8f7] lg:flex">
      {mobileOpen && <button aria-label="Đóng menu" onClick={closeMobile} className="fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[2px] lg:hidden" />}
      <aside className={`safespend-sidebar fixed inset-y-0 left-0 z-50 flex w-[286px] flex-col border-r border-white/[0.07] bg-[#073f32] px-3.5 pb-4 pt-5 text-white shadow-2xl shadow-emerald-950/20 transition-[width,transform] duration-300 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 lg:shadow-none ${collapsed ? 'lg:w-[88px]' : 'lg:w-[286px]'} ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className={`flex h-12 items-center ${collapsed ? 'lg:justify-center' : 'justify-between'}`}>
          <button className="flex min-w-0 items-center gap-3 rounded-xl text-left" onClick={() => { navigate('/dashboard'); closeMobile(); }}>
            <span className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-gradient-to-br from-white to-emerald-100 text-[21px] font-black tracking-tight text-emerald-800 shadow-lg shadow-black/10">S</span>
            {!collapsed && <span className="min-w-0"><span className="block text-[19px] font-extrabold leading-5 tracking-[-0.045em] text-white">SafeSpend</span><span className="mt-1 block text-[9px] font-bold uppercase tracking-[0.2em] text-emerald-200/65">Personal finance</span></span>}
          </button>
          <button onClick={() => setCollapsed(v => !v)} aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'} className="hidden h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/10 text-emerald-100/65 transition hover:border-white/20 hover:bg-white/10 hover:text-white lg:grid">
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          </button>
          <button onClick={closeMobile} aria-label="Đóng menu" className="grid h-9 w-9 place-items-center rounded-xl text-emerald-100 hover:bg-white/10 lg:hidden"><X size={19} /></button>
        </div>

        <div className="my-5 h-px bg-gradient-to-r from-white/15 via-white/10 to-transparent" />

        <nav aria-label="Điều hướng chính" className="safespend-sidebar-scroll min-h-0 flex-1 space-y-5 overflow-y-auto pb-3">
          {navigationGroups.map((group) => (
            <section key={group.title}>
              {!collapsed && <h2 className="mb-2.5 px-3 text-[9px] font-extrabold uppercase tracking-[0.19em] text-emerald-200/55">{group.title}</h2>}
              <div className="space-y-1">
                {group.items.filter(([to]) => enabled(to)).map(([to, Icon, label]) => <SidebarLink key={to} to={to} Icon={Icon} label={label} collapsed={collapsed} onNavigate={closeMobile} />)}
              </div>
            </section>
          ))}
          {user?.role === 'operator' && <SidebarLink to="/operations" Icon={Shield} label="Báo cáo vận hành" collapsed={collapsed} onNavigate={closeMobile} />}
          {user?.role === 'admin' && (
            <section className="border-t border-white/10 pt-4">
              {!collapsed && <h2 className="mb-2.5 px-3 text-[9px] font-extrabold uppercase tracking-[0.19em] text-emerald-200/55">Hệ thống</h2>}
              <SidebarLink to="/admin" Icon={Shield} label="Quản trị hệ thống" collapsed={collapsed} onNavigate={closeMobile} />
            </section>
          )}
        </nav>
        <div className="flex justify-center text-emerald-50"><PrivacyToggle compact={collapsed} /></div>

        <div className="my-3 h-px bg-gradient-to-r from-white/15 via-white/10 to-transparent" />
        <div className={`flex items-center gap-2.5 rounded-2xl border border-white/[0.09] bg-white/[0.055] p-2.5 transition-colors hover:bg-white/[0.085] ${collapsed ? 'lg:justify-center lg:px-1.5' : ''}`}>
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-emerald-100 to-emerald-200 text-emerald-900 shadow-inner"><User size={18} strokeWidth={2.1} /></div>
          {!collapsed && <div className="min-w-0 flex-1"><p className="truncate text-[13px] font-bold tracking-[-0.01em] text-white">{user?.name || 'Người dùng'}</p><p className="mt-0.5 truncate text-[11px] font-medium text-emerald-100/55">{user?.email || 'Tài khoản SafeSpend'}</p></div>}
          <button onClick={doLogout} title="Đăng xuất" aria-label="Đăng xuất" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-emerald-100/65 transition hover:bg-rose-500/15 hover:text-rose-200"><LogOut size={17} /></button>
        </div>
        {!collapsed && <div className="mt-3 flex items-center justify-center gap-1.5 text-[9px] font-semibold tracking-[0.04em] text-emerald-200/35"><Sparkles size={11} /> SafeSpend · Finance made clearer</div>}
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-[66px] items-center justify-between border-b border-slate-200/70 bg-white/90 px-4 backdrop-blur-xl md:px-7 lg:hidden">
          <button onClick={() => setMobileOpen(true)} aria-label="Mở menu" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-700"><Menu size={20} /></button>
          <button onClick={() => navigate('/dashboard')} className="font-extrabold tracking-tight text-emerald-900">SafeSpend</button>
          <div className="flex items-center gap-1"><GlobalSearch pages={searchPages} compact/><PrivacyToggle compact /></div>
        </header>
        <main className="min-w-0 p-4 md:p-7 xl:p-9"><div className="mx-auto w-full max-w-[1600px]">
          <div className="hidden lg:block mb-4 max-w-sm"><GlobalSearch pages={searchPages}/></div>
          {site.maintenance && <Link to="/admin/controls" className="mb-4 block rounded-xl bg-amber-100 p-3 text-sm font-semibold text-amber-900">Đang bảo trì · Quản lý chế độ bảo trì</Link>}
          {enabled('/offline') && <OfflineStatus userId={user.id} />}
          {enabled(pathname) ? <Outlet /> : <Unavailable />}
        </div></main>
      </div>
      {enabled('/ai') && !pathname.startsWith('/admin') && <FloatingAIChat />}
    </div>
    </PrivacyProvider>
  );
}
