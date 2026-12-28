import { Unavailable, useSite } from '../../contexts/Site';
import { AdminActivity, AdminControls, AdminSupport } from './AdminOperations';
import { useState } from 'react';
import { Link, NavLink, Route, Routes, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import {
  LayoutDashboard,
  ArrowLeft,
  LogOut,
  Headset,
  SlidersHorizontal,
  ChartSpline,
  Users,
  MonitorSmartphone,
  ArrowLeftRight,
  Wallet,
  PiggyBank,
  ChartNoAxesCombined,
  ClipboardList,
  Bell,
  Settings,
  Bot,
  Activity,
  ShieldCheck,
  Database,
  Menu,
  X
} from 'lucide-react';
import {
  AdminDashboard,
  AdminUsers,
  AdminSessions,
  AdminTransactions,
  AdminWallets,
  AdminBudgets,
  AdminReports,
  AdminAuditLogs,
  AdminNotifications,
  AdminSystemSettings,
  AdminAISettings,
  AdminMonitoring,
  AdminRoles,
  AdminBackups
} from './modules';
import '../../styles/Admin/Admin.css';
const labels = [
    'Tổng quan',
    'Hoạt động hằng ngày',
    'Phân công hỗ trợ',
    'Điều khiển website',
    'Người dùng',
    'Phiên đăng nhập',
    'Giao dịch',
    'Ví',
    'Ngân sách',
    'Báo cáo',
    'Audit logs',
    'Thông báo',
    'Cài đặt hệ thống',
    'AI',
    'Giám sát',
    'Vai trò',
    'Sao lưu'
  ],
  slugs = [
    '',
    'activity',
    'support',
    'controls',
    'users',
    'sessions',
    'transactions',
    'wallets',
    'budgets',
    'reports',
    'audit-logs',
    'notifications',
    'system-settings',
    'ai-settings',
    'monitoring',
    'roles',
    'backups'
  ],
  icons = [
    LayoutDashboard,
    ChartSpline,
    Headset,
    SlidersHorizontal,
    Users,
    MonitorSmartphone,
    ArrowLeftRight,
    Wallet,
    PiggyBank,
    ChartNoAxesCombined,
    ClipboardList,
    Bell,
    Settings,
    Bot,
    Activity,
    ShieldCheck,
    Database
  ],
  pages = [
    AdminDashboard,
    AdminActivity,
    AdminSupport,
    AdminControls,
    AdminUsers,
    AdminSessions,
    AdminTransactions,
    AdminWallets,
    AdminBudgets,
    AdminReports,
    AdminAuditLogs,
    AdminNotifications,
    AdminSystemSettings,
    AdminAISettings,
    AdminMonitoring,
    AdminRoles,
    AdminBackups
  ];
export default function Admin() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const { enabled, site } = useSite();
  const [open, setOpen] = useState(false);
  if (user?.role !== 'admin') return <Navigate to="/dashboard" replace />;
  return (
    <div className="admin-shell">
      {open && <button className="admin-scrim" onClick={() => setOpen(false)} aria-label="Đóng menu" />}
      <aside className={`admin-sidebar ${open ? 'admin-sidebar-open' : ''}`}>
        <div className="admin-brand">
          <b>SafeSpend</b>
          <small>QUẢN TRỊ HỆ THỐNG</small>
          <button aria-label="Đóng menu quản trị" className="admin-mobile-close" onClick={() => setOpen(false)}>
            <X />
          </button>
        </div>
        <nav>
          {labels.map((label, i) => {
            if (!enabled('/admin/' + slugs[i])) return null;
            const I = icons[i];
            return (
              <NavLink
                key={label}
                end={!slugs[i]}
                to={slugs[i] ? '/admin/' + slugs[i] : '/admin'}
                onClick={() => setOpen(false)}
                className={({ isActive }) => 'admin-nav-link ' + (isActive ? 'is-active' : '')}
              >
                <I size={18} />
                {label}
              </NavLink>
            );
          })}
        </nav>
        <footer className="admin-user">
          <button className="flex items-center gap-2 py-1" onClick={logout}>
            <LogOut size={16} />
            Đăng xuất
          </button>
        </footer>
      </aside>
      <main className="admin-main">
        <header className="admin-topbar">
          <button aria-label="Mở menu quản trị" className="admin-mobile-menu" onClick={() => setOpen(true)}>
            <Menu />
          </button>
          <div className="admin-back-links">
            {pathname.replace(/\/+$/, '') !== '/admin' && <Link className="admin-back-link" to="/admin"><ArrowLeft size={16}/>Quay lại</Link>}
            <Link className="admin-back-link" to="/dashboard">Về SafeSpend</Link>
          </div>
          <b className="truncate">{user?.name || user?.email}</b>
        </header>
        <div className="admin-content">
          {site.maintenance && (
            <Link
              to="/admin/controls"
              className="mb-4 block rounded-xl bg-amber-100 p-3 text-sm font-semibold text-amber-900"
            >
              Đang bảo trì · Quản lý chế độ bảo trì
            </Link>
          )}
          {!enabled(pathname) ? (
            <Unavailable />
          ) : (
            <Routes>
              {pages.map((P, i) => (
                <Route key={labels[i]} path={slugs[i] || ''} element={<P />} />
              ))}
              <Route path="*" element={<Navigate to="/admin" replace />} />
            </Routes>
          )}
        </div>
      </main>
    </div>
  );
}
