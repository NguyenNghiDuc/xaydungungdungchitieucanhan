import { SiteProvider } from './contexts/Site';
import { Challenges, Rules, Subscriptions } from './pages/Planning';
import Offline from './pages/Offline';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import AppLayout from './layouts/AppLayout';
import AuthPage from './pages/AuthPage';
import VerifyEmail from './pages/VerifyEmail';
import Dashboard from './pages/Dashboard';
import Transactions from './pages/Transactions';
import Wallets from './pages/Wallets';
import Budgets from './pages/Budgets';
import AIChat from './pages/AIChat';
import Categories from './pages/Categories';
import Settings from './pages/Settings';
import Goals from './pages/Goals';
import Debts from './pages/Debts';
import Reports from './pages/Reports';
import Notifications from './pages/Notifications';
import Admin from './pages/Admin/Admin';
import Assets from './pages/Assets';
import ExpenseGroups from './pages/ExpenseGroups';
import Calendar from './pages/Calendar';
import Recurring from './pages/Recurring';
import { Ledger, Converter } from './pages/Money';
import Transfers from './pages/Transfers';
import Reconciliation from './pages/Reconciliation';
import Investments from './pages/Investments';
import LongTermPlans from './pages/LongTermPlans';

import Support from './pages/Support';
import AdminReports from './pages/Admin/AdminReports';

function Operations() {
  const { user } = useAuth();
  return user.role === 'operator' ? <AdminReports summaryOnly /> : <Navigate to="/dashboard" replace />;
}

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="grid min-h-screen place-items-center">Đang tải...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.emailVerifiedAt) return <Navigate to="/verify-email" replace />;
  return children;
}
export default function App() {
  return <AuthProvider><SiteProvider><Routes>
    <Route path="/verify-email" element={<VerifyEmail />} />
    <Route path="/login" element={<AuthPage />} />
    <Route element={<Protected><AppLayout /></Protected>}>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/dashboard" element={<Dashboard />} />
      <Route path="/transactions" element={<Transactions />} />
      <Route path="/wallets" element={<Wallets />} />
      <Route path="/categories" element={<Categories />} />
      <Route path="/budgets" element={<Budgets />} />
      <Route path="/goals" element={<Goals />} />
      <Route path="/installments" element={<Ledger key="installments" kind="installments" />} />
      <Route path="/cards" element={<Ledger key="cards" kind="cards" />} />
      <Route path="/currency" element={<Converter />} />
      <Route path="/debts" element={<Debts />} />
      <Route path="/assets" element={<Assets />} />
      <Route path="/reconciliation" element={<Reconciliation />} />
      <Route path="/investments" element={<Investments />} />
      <Route path="/long-term-plans" element={<LongTermPlans />} />
      <Route path="/transfers" element={<Transfers />} />
      <Route path="/groups" element={<ExpenseGroups key="groups" />} />
      <Route path="/family" element={<ExpenseGroups key="family" family />} />
      <Route path="/subscriptions" element={<Subscriptions />} />
      <Route path="/rules" element={<Rules />} />
      <Route path="/challenges" element={<Challenges />} />
      <Route path="/offline" element={<Offline />} />
      <Route path="/calendar" element={<Calendar />} />
      <Route path="/recurring" element={<Recurring />} />
      <Route path="/reports" element={<Reports />} />
      <Route path="/notifications" element={<Notifications />} />
      <Route path="/ai" element={<AIChat />} />
      <Route path="/support" element={<Support />} />
      <Route path="/operations" element={<Operations />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="/admin/*" element={<Admin />} />
    </Route>
  </Routes></SiteProvider></AuthProvider>;
}
