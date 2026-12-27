import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { MailCheck, ArrowRight } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../services/api';
import { OtpInput, ResendButton } from '../components/OtpInput';

export default function VerifyEmail() {
  const { user, updateUser, logout } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(Boolean(user?.verificationSent));
  const [error, setError] = useState(user?.verificationSent === false ? 'Tài khoản đã được tạo nhưng chưa gửi được email. Hãy yêu cầu mã mới.' : '');
  if (!user) return <Navigate to="/login" replace />;
  if (user.emailVerifiedAt) return <Navigate to="/dashboard" replace />;

  const requestCode = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.get('/auth/me');
      if (data.emailVerifiedAt) { updateUser(data); return false; }
      await api.post('/auth/email/otp/request');
      setSent(true);
      setCode('');
      return true;
    } catch (failure) {
      setError(failure.response?.data?.message || 'Chưa gửi được mã. Vui lòng thử lại.');
      return false;
    } finally { setBusy(false); }
  };

  const verify = async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/auth/email/otp/verify', { code });
      updateUser({ emailVerifiedAt: data.emailVerifiedAt });
    } catch (failure) {
      setError(failure.response?.data?.message || 'Chưa thể xác minh email. Vui lòng thử lại.');
    } finally { setBusy(false); }
  };

  return (
    <main className="grid min-h-screen place-items-center px-4 py-8">
      <section className="card w-full max-w-md rounded-3xl sm:p-8">
        <div className="flex items-center gap-3 font-bold text-emerald-700">
          <span className="rounded-xl bg-emerald-50 p-2.5"><MailCheck size={24} /></span> SafeSpend
        </div>
        <h1 className="mt-6 text-2xl font-bold tracking-tight">Xác minh email</h1>
        <p role="status" className="mt-2 break-words text-sm leading-6 text-slate-600">
          {sent ? 'Kiểm tra mã vừa gửi đến ' : 'Nhận mã để xác minh địa chỉ '}<strong>{user.email}</strong>.
          {' '}Mã có hiệu lực trong 10 phút. Hãy dùng mã mới nhất.
        </p>
        <form className="mt-6 space-y-4" onSubmit={verify}>
          <OtpInput value={code} onChange={setCode} disabled={busy} />
          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
          <button className="btn-primary w-full py-3" disabled={busy || code.length !== 6}>
            Xác minh và tiếp tục <ArrowRight size={18} />
          </button>
        </form>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <ResendButton onSend={requestCode} disabled={busy} initialDelay={sent ? 60 : 0} label={sent ? 'Gửi lại mã' : 'Gửi mã xác minh'} />
          <button type="button" className="py-2 text-sm font-medium text-slate-600" disabled={busy} onClick={logout}>Đổi tài khoản</button>
        </div>
      </section>
    </main>
  );
}
