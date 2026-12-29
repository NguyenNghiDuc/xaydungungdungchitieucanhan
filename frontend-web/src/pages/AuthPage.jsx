import { useSite } from '../contexts/Site';
import GoogleButton from '../components/GoogleButton';
import { useState, useEffect } from 'react';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { Navigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, ShieldCheck, WalletCards, Sparkles, LockKeyhole, Mail, UserRound, Fingerprint } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../services/api';
import { OtpInput, ResendButton } from '../components/OtpInput';
import '../styles/AuthPage.css';

export default function AuthPage() {
  const { site } = useSite();
  const [mode, setMode] = useState('login');
  const [challengeToken, setChallengeToken] = useState('');
  const [factorMethod,setFactorMethod]=useState('email');
  const [recovery,setRecovery]=useState(false);
  const [passkeys,setPasskeys]=useState(false);
  useEffect(()=>{api.get('/auth/passkeys/available').then(({data})=>setPasskeys(data.enabled&&browserSupportsWebAuthn())).catch(()=>{});},[]);
  const [form, setForm] = useState({ name: '', email: '', password: '', code: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const { user, login, googleLogin, passkeyLogin, verifyTwoFactorLogin, register } = useAuth();

  const startFactor=result=>{setChallengeToken(result.challengeToken);setFactorMethod(result.method||'email');setRecovery(false);setForm(current=>({...current,password:'',code:''}));setShowPassword(false);setMode('twoFactor');};
  const loginWithPasskey=async()=>{if(busy)return;setBusy(true);setError('');setNotice('');try{const result=await passkeyLogin();if(result.requiresTwoFactor)startFactor(result);}catch(err){setError(err.response?.data?.message||'Không đăng nhập được bằng Passkey. Bạn có thể dùng mật khẩu.');}finally{setBusy(false);}};
  if (user) return <Navigate to={user.emailVerifiedAt ? '/dashboard' : '/verify-email'} replace />;

  const changeMode = (next) => {
    if (busy) return;
    setForm(current => ({ ...current, password: '', code: '' }));
    setConfirmation('');
    setMode(next);
    setError('');
    setNotice('');
    setShowPassword(false);
    setChallengeToken('');
  };

  const resend = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'twoFactor') {
        const { data } = await api.post('/auth/login/2fa/resend', { challengeToken });
        setChallengeToken(data.challengeToken);
      } else {
        await api.post('/auth/forgot-password', { email: form.email });
      }
      setForm(current => ({ ...current, code: '' }));
      setNotice('Hãy kiểm tra hộp thư và nhập mã mới nhất.');
      return true;
    } catch (failure) {
      setError(failure.response?.data?.message || 'Chưa gửi được mã. Vui lòng thử lại.');
      return false;
    } finally { setBusy(false); }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (['register', 'reset'].includes(mode) && confirmation !== form.password) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'login') {
        const result = await login(form.email, form.password);
        if (result?.requiresTwoFactor) {
          startFactor(result);
        }
      } else if (mode === 'twoFactor') {
        await verifyTwoFactorLogin(challengeToken, form.code);
      } else if (mode === 'register') {
        await register(form);
      } else if (mode === 'forgot') {
        await api.post('/auth/forgot-password', { email: form.email });
        setNotice('Nếu email tồn tại, mã khôi phục sẽ được gửi. Hãy kiểm tra hộp thư của bạn.');
        setMode('reset');
      } else {
        await api.post('/auth/reset-password', { email: form.email, code: form.code, password: form.password });
        setNotice('Mật khẩu đã được đặt lại. Bạn có thể đăng nhập.');
        setMode('login');
        setForm({ ...form, password: '', code: '' });
        setConfirmation('');
        setShowPassword(false);
      }
    } catch (err) {
      if (err.response) setError(err.response.data?.message || `Máy chủ trả về lỗi HTTP ${err.response.status}`);
      else if (err.code === 'ECONNABORTED') setError('Máy chủ phản hồi quá lâu. Hãy kiểm tra API đang chạy.');
      else setError('Không kết nối được API. Hãy kiểm tra máy chủ và địa chỉ API.');
    } finally {
      setBusy(false);
    }
  };

  const title = {
    login: 'Chào mừng trở lại',
    register: 'Tạo tài khoản mới',
    forgot: 'Khôi phục mật khẩu',
    reset: 'Đặt mật khẩu mới',
    twoFactor: 'Xác thực bảo mật'
  }[mode];

  const subtitle = {
    login: 'Đăng nhập để tiếp tục quản lý tài chính của bạn.',
    register: 'Bắt đầu xây dựng thói quen tài chính tốt hơn.',
    forgot: 'Nhập email đã đăng ký để nhận mã khôi phục.',
    reset: 'Mã khôi phục có hiệu lực trong 10 phút.',
    twoFactor: factorMethod==='totp'?'Nhập mã 6 số từ Authenticator hoặc mã khôi phục đã lưu.':`Nhập mã gửi đến ${form.email || 'email của bạn'}. Mã có hiệu lực trong 10 phút.`
  }[mode];

  const fieldClass = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10';
  const isPasswordMode = ['login', 'register', 'reset'].includes(mode);

  return (
    <div className="min-h-screen bg-[#f5f7f5] lg:grid lg:grid-cols-[0.92fr_1.08fr]">
      <section className="relative hidden min-h-screen overflow-hidden bg-[#063f35] px-12 py-10 text-white lg:flex lg:flex-col lg:justify-between xl:px-16">
        <div className="pointer-events-none absolute -right-36 top-20 h-[28rem] w-[28rem] rounded-full border border-emerald-300/10" />
        <div className="pointer-events-none absolute -right-20 top-36 h-[20rem] w-[20rem] rounded-full border border-emerald-300/10" />
        <div className="pointer-events-none absolute -bottom-48 -left-32 h-[28rem] w-[28rem] rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-xl font-black text-emerald-800 shadow-lg">S</span>
          <span><span className="block text-xl font-extrabold tracking-tight">SafeSpend</span><span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-emerald-200/70">Personal finance</span></span>
        </div>

        <div className="relative max-w-xl py-12">
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-emerald-200/20 bg-white/5 px-4 py-2 text-xs font-semibold text-emerald-100"><Sparkles size={15}/> Tài chính rõ ràng, tương lai chủ động</div>
          <h2 className="text-5xl font-extrabold leading-[1.15] tracking-tight xl:text-6xl">Làm chủ dòng tiền.<br/><span className="text-emerald-300">Sống theo kế hoạch.</span></h2>
          <p className="mt-6 max-w-md text-base leading-7 text-emerald-100/75">Theo dõi thu chi, quản lý ngân sách và hiểu rõ sức khỏe tài chính trong một không gian duy nhất.</p>
          <div className="mt-10 grid max-w-md grid-cols-2 gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4"><WalletCards className="mb-3 text-emerald-300" size={22}/><p className="text-sm font-semibold">Quản lý tập trung</p><p className="mt-1 text-xs text-emerald-100/60">Ví tiền và giao dịch</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4"><ShieldCheck className="mb-3 text-emerald-300" size={22}/><p className="text-sm font-semibold">Bảo mật tài khoản</p><p className="mt-1 text-xs text-emerald-100/60">Kiểm soát truy cập</p></div>
          </div>
        </div>
        <p className="relative text-xs text-emerald-200/50">© {new Date().getFullYear()} SafeSpend. Quản lý tài chính thông minh.</p>
      </section>

      <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[460px]">
          <div className="mb-9 flex items-center gap-3 lg:hidden">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-700 text-lg font-black text-white">S</span>
            <span className="text-xl font-extrabold text-emerald-900">SafeSpend</span>
          </div>

          <div className="mb-8">
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800"><LockKeyhole size={21}/></div>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">{title}</h1>
            <p className="mt-2 break-words text-sm leading-6 text-slate-500">{subtitle}</p>
          </div>

          {(mode === 'login' || mode === 'register') && (
            <div className="mb-7 grid grid-cols-2 rounded-xl bg-slate-200/70 p-1">
              <button type="button" onClick={() => changeMode('login')} className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition ${mode === 'login' ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>Đăng nhập</button>
              <button type="button" onClick={() => changeMode('register')} className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition ${mode === 'register' ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>Đăng ký</button>
            </div>
          )}

          <form onSubmit={submit} className="space-y-5">
            {mode === 'register' && <div><label className="mb-2 block text-sm font-semibold text-slate-700">Họ và tên</label><div className="relative"><UserRound className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18}/><input className={`${fieldClass} pl-11`} autoComplete="name" aria-label="Họ và tên" minLength={2} maxLength={100} placeholder="Nguyễn Văn A" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div></div>}
            {mode !== 'twoFactor' && <div><label className="mb-2 block text-sm font-semibold text-slate-700">Email</label><div className="relative"><Mail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18}/><input className={`${fieldClass} pl-11`} type="email" aria-label="Email" readOnly={mode === 'reset'} autoComplete="email" placeholder="you@example.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div></div>}
            {['reset', 'twoFactor'].includes(mode) && (
              mode==='twoFactor'&&factorMethod==='totp'&&recovery ? <label className="block text-sm font-semibold">Mã khôi phục 16 ký tự<input className={fieldClass+' mt-2'} autoComplete="one-time-code" required maxLength={16} pattern="[A-Fa-f0-9]{16}" value={form.code} onChange={e=>setForm({...form,code:e.target.value.replace(/[^a-fA-F0-9]/g,'')})}/></label> : <OtpInput disabled={busy} value={form.code} onChange={code => setForm({ ...form, code })} />
            )}
            {isPasswordMode && <div><div className="mb-2 flex items-center justify-between"><label className="text-sm font-semibold text-slate-700">{mode === 'reset' ? 'Mật khẩu mới' : 'Mật khẩu'}</label>{mode === 'login' && <button type="button" onClick={() => changeMode('forgot')} className="text-xs font-semibold text-emerald-700 hover:text-emerald-900">Quên mật khẩu?</button>}</div><div className="relative"><input className={`${fieldClass} pr-12`} aria-label={mode === 'reset' ? 'Mật khẩu mới' : 'Mật khẩu'} type={showPassword ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'login' ? 1 : 8} maxLength={128} placeholder="••••••••" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required/><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div>{mode !== 'login' && <p className="mt-2 text-xs text-slate-400">Mật khẩu cần có ít nhất 8 ký tự.</p>}</div>}
            {['register', 'reset'].includes(mode) && (
              <label className="block text-sm font-semibold text-slate-700">
                Xác nhận mật khẩu
                <input className={`${fieldClass} mt-2 font-normal`} type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password" value={confirmation} required maxLength={128}
                  onChange={event => setConfirmation(event.target.value)} placeholder="Nhập lại mật khẩu" />
              </label>
            )}
            {site?.maintenance && <p role="status" className="break-words rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{site.message}</p>}
            {notice && <p role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800">{notice}</p>}
            {error && <p role="alert" className="rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-700">{error}</p>}
            <button disabled={busy} className="group flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3.5 text-sm font-bold text-white shadow-lg shadow-emerald-900/15 transition hover:-translate-y-0.5 hover:bg-emerald-800 hover:shadow-xl disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60">{busy ? 'Đang xử lý…' : ({ login: 'Đăng nhập', register: 'Tạo tài khoản', forgot: 'Gửi mã khôi phục', reset: 'Lưu mật khẩu mới', twoFactor: 'Xác minh và tiếp tục' }[mode])}<ArrowRight size={17} className="transition-transform group-hover:translate-x-1"/></button>
            {(mode==='reset'||(mode==='twoFactor'&&factorMethod==='email')) && (
              <div className="flex justify-center"><ResendButton onSend={resend} disabled={busy} /></div>
            )}
          </form>
          {mode==='twoFactor'&&factorMethod==='totp'&&<button type="button" className="btn-secondary w-full mt-3" disabled={busy} onClick={()=>{setRecovery(!recovery);setForm({...form,code:''});}}>{recovery?'Nhập mã Authenticator':'Dùng mã khôi phục'}</button>}
          {mode==='login'&&passkeys&&<button type="button" className="btn-secondary w-full mt-3" disabled={busy} onClick={loginWithPasskey}><Fingerprint size={19}/>Đăng nhập bằng Passkey</button>}
          {['login', 'register'].includes(mode) && <GoogleButton onCredential={async credential => {
            if (busy) return;
            setBusy(true);
            setError('');
            setNotice('');
            try {
              const result = await googleLogin(credential);
              if (result.requiresTwoFactor) {
                startFactor(result);
              }
            } finally { setBusy(false); }
          }} />}

          {!['login', 'register'].includes(mode) && <button type="button" onClick={() => changeMode('login')} className="mt-6 w-full text-center text-sm font-semibold text-emerald-700 hover:text-emerald-900">Quay lại đăng nhập</button>}
          <p className="mt-8 text-center text-xs leading-5 text-slate-400">Bằng việc tiếp tục, bạn đồng ý sử dụng SafeSpend có trách nhiệm và bảo vệ thông tin đăng nhập của mình.</p>
        </div>
      </section>
    </div>
  );
}
