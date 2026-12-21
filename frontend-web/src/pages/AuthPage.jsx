import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../services/api';

export default function AuthPage() {
  const [mode, setMode] = useState('login');
  const [challengeToken, setChallengeToken] = useState('');
  const [form, setForm] = useState({ name: '', email: '', password: '', code: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const { login, verifyTwoFactorLogin, register } = useAuth();
  const navigate = useNavigate();
  const submit = async (event) => {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true);
    try {
      if (mode === 'login') {
        const result = await login(form.email, form.password);
        if (result?.requiresTwoFactor) {
          setChallengeToken(result.challengeToken);
          setMode('twoFactor');
          setNotice(result.message || 'Nhập mã OTP đã gửi tới email.');
        } else navigate('/dashboard');
      } else if (mode === 'twoFactor') {
        await verifyTwoFactorLogin(challengeToken, form.code);
        navigate('/dashboard');
      } else if (mode === 'register') {
        await register(form);
        navigate('/dashboard');
      } else if (mode === 'forgot') {
        await api.post('/auth/forgot-password', { email: form.email });
        setNotice('Nếu email tồn tại, mã khôi phục sẽ được gửi. Nhập mã để đặt lại mật khẩu.');
        setMode('reset');
      } else {
        await api.post('/auth/reset-password', { email: form.email, code: form.code, password: form.password });
        setNotice('Mật khẩu đã được đặt lại. Hãy đăng nhập.');
        setMode('login');
        setForm({ ...form, password: '' });
      }
    } catch (err) {
      if (err.response) setError(err.response.data?.message || `Máy chủ trả về lỗi HTTP ${err.response.status}`);
      else if (err.code === 'ECONNABORTED') setError('Máy chủ phản hồi quá lâu. Hãy kiểm tra API đang chạy.');
      else setError('Không kết nối được API. Hãy kiểm tra máy chủ và địa chỉ API.');
    }
    finally { setBusy(false); }
  };
  const title = { login: 'Chào mừng trở lại', register: 'Tạo tài khoản', forgot: 'Quên mật khẩu', reset: 'Đặt lại mật khẩu', twoFactor: 'Xác thực hai bước' }[mode];
  return (
    <div className="grid min-h-screen bg-emerald-950 lg:grid-cols-2">
      <div className="hidden flex-col justify-between p-12 text-white lg:flex"><div className="text-2xl font-bold">SafeSpend</div><div><p className="max-w-md text-4xl font-bold leading-tight">Kiểm soát tài chính, sống chủ động hơn.</p><p className="mt-4 max-w-sm text-emerald-100">Theo dõi thu chi, đặt ngân sách và nhận tư vấn từ AI local.</p></div><p className="text-sm text-emerald-300">Dữ liệu tài chính của bạn được bảo mật.</p></div>
      <div className="grid place-items-center bg-slate-50 p-5">
        <form onSubmit={submit} className="w-full max-w-md rounded-3xl border bg-white p-7 shadow-xl md:p-9">
          <h1 className="text-2xl font-bold">{title}</h1><p className="mt-1 text-sm text-slate-500">{mode === 'login' ? 'Đăng nhập để quản lý tài chính' : mode === 'register' ? 'Bắt đầu hành trình quản lý chi tiêu' : mode === 'twoFactor' ? 'Nhập mã 6 số được gửi tới email của bạn.' : 'Mã xác thực chỉ có hiệu lực trong thời gian ngắn.'}</p>
          {mode === 'register' && <div className="mt-6"><label className="label">Họ và tên</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>}
          <div className="mt-5"><label className="label">Email</label><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
          {['reset', 'twoFactor'].includes(mode) && <div className="mt-4"><label className="label">Mã OTP</label><input className="input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required /></div>}
          {['login', 'register', 'reset'].includes(mode) && <div className="mt-4"><label className="label">{mode === 'reset' ? 'Mật khẩu mới' : 'Mật khẩu'}</label><input className="input" type="password" minLength={mode === 'login' ? 1 : 8} maxLength={128} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>}
          {notice && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
          {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-600">{error}</p>}
          <button disabled={busy} className="btn-primary mt-6 w-full">{busy ? 'Đang xử lý…' : { login: 'Đăng nhập', register: 'Đăng ký', forgot: 'Gửi mã khôi phục', reset: 'Đặt lại mật khẩu', twoFactor: 'Xác minh và đăng nhập' }[mode]}</button>
          {mode === 'login' && <button type="button" className="mt-3 w-full text-sm text-slate-500" onClick={() => setMode('forgot')}>Quên mật khẩu?</button>}
          <button type="button" className="mt-4 w-full text-sm font-medium text-emerald-700" onClick={() => { setError(''); setNotice(''); setChallengeToken(''); setMode(mode === 'login' || mode === 'forgot' || mode === 'reset' || mode === 'twoFactor' ? 'register' : 'login'); }}>{mode === 'login' ? 'Chưa có tài khoản? Đăng ký' : 'Quay lại đăng nhập'}</button>
        </form>
      </div>
    </div>
  );
}
