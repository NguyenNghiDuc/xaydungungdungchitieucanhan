import SecurityExperience from '../components/SecurityExperience';
import WebPushSettings from '../components/WebPushSettings';
import Onboarding from '../components/Onboarding';
import { useSite } from '../contexts/Site';
import GoogleButton from '../components/GoogleButton';
import { useEffect, useState } from 'react';
import { api, endSession } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { applyTheme } from '../utils/theme';
import '../styles/Settings.css';

const initialSettings = {
  theme: 'light', language: 'vi', currency: 'VND', dateFormat: 'dd/MM/yyyy',
  notificationPreferences: { budget: true, goal: true, debt: true, transaction: true, recurring: true, system: true, wallet: true, anomaly: true, weekly: true, daily: false, monthlyReport: true }
};

export default function Settings() {
  const {enabled}=useSite();
  const { user, updateUser, logout } = useAuth();
  const [profile, setProfile] = useState({ name: user?.name || '', phoneNumber: user?.phoneNumber || '' });
  const [settings, setSettings] = useState(initialSettings);
  const [sessions, setSessions] = useState([]);
  const [securityActivity, setSecurityActivity] = useState([]);
  const [securityRisk, setSecurityRisk] = useState(null);
  const [twoFactorPassword, setTwoFactorPassword] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [twoFactorAction, setTwoFactorAction] = useState('');
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [showAllActivity, setShowAllActivity] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');

  const loadSessions = () => api.get('/auth/sessions').then(({ data }) => setSessions(data));
  const loadSecurityActivity = () => api.get('/auth/security/activity').then(({ data }) => setSecurityActivity(data));
  const loadSecurityRisk = () => api.get('/auth/security/risk').then(({ data }) => setSecurityRisk(data));
  useEffect(() => {
    api.get('/settings').then(({ data }) => {
      setSettings({ ...initialSettings, ...data, notificationPreferences: { ...initialSettings.notificationPreferences, ...data.notificationPreferences } });
      applyTheme(data.theme || 'light');
    }).catch((failure) => setError(failure.response?.data?.message || 'Không thể tải cài đặt'));
    loadSessions().catch((failure) => setError(failure.response?.data?.message || 'Không thể tải phiên đăng nhập'));
    loadSecurityActivity().catch(() => setSecurityActivity([]));
    loadSecurityRisk().catch(() => setSecurityRisk(null));
    if (user?.avatar) {
      api.get(user.avatar.replace('/api', ''), { responseType: 'blob' })
        .then(({ data }) => setAvatarUrl(URL.createObjectURL(data)))
        .catch(() => setAvatarUrl(''));
    }
  }, []);

  const save = async (action, success) => {
    setError(''); setMessage('');
    try { await action(); setMessage(success); }
    catch (failure) { setError(failure.response?.data?.message || 'Không thể lưu thay đổi'); }
  };
  const changeSettings = (value) => {
    setSettings(value);
    applyTheme(value.theme);
  };
  const saveSettings = async () => { setSavingSettings(true); await save(async () => { const { data } = await api.put('/settings', Object.fromEntries(Object.keys(initialSettings).map(key => [key, settings[key]]))); setSettings((current) => ({ ...current, ...data })); applyTheme(data.theme || settings.theme); }, 'Đã lưu cài đặt'); setSavingSettings(false); };
  const updateProfile = async (event) => {
    event.preventDefault();
    if (profile.name.trim().length < 2) { setError('Họ tên phải có ít nhất 2 ký tự'); return; }
    setSavingProfile(true);
    await save(async () => {
      const { data } = await api.put('/auth/me', profile);
      updateUser(data);
    }, 'Đã cập nhật hồ sơ');
    setSavingProfile(false);
  };
  const uploadAvatar = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError('Ảnh phải là JPEG, PNG hoặc WebP và không quá 5MB');
      event.target.value = '';
      return;
    }
    await save(async () => {
      const form = new FormData();
      form.append('avatar', file);
      const { data } = await api.post('/auth/me/avatar', form);
      updateUser({ avatar: data.avatar });
      setAvatarUrl(URL.createObjectURL(file));
    }, 'Đã cập nhật ảnh đại diện');
  };
  const changePassword = async (event) => {
    event.preventDefault();
    if (passwords.newPassword !== passwords.confirmPassword) { setError('Mật khẩu xác nhận không khớp'); return; }
    if (passwords.newPassword.length < 8) { setError('Mật khẩu mới cần ít nhất 8 ký tự'); return; }
    setChangingPassword(true);
    await save(async () => {
      const { currentPassword, newPassword } = passwords;
      await api.put('/auth/password', { currentPassword, newPassword });
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
      await loadSessions();
      await loadSecurityActivity();
      await loadSecurityRisk();
    }, 'Đã đổi mật khẩu');
    setChangingPassword(false);
  };
  const revokeSession = (id) => {
    if (!window.confirm('Đăng xuất thiết bị này? Thiết bị sẽ cần đăng nhập lại.')) return;
    return save(async () => {
      await api.delete(`/auth/sessions/${id}`);
      await Promise.all([loadSessions(), loadSecurityActivity(), loadSecurityRisk()]);
    }, 'Đã thu hồi phiên đăng nhập');
  };
  const requestTwoFactorChange = async (action) => {
    if (twoFactorBusy) return;
    setTwoFactorBusy(true);
    await save(async () => {
      await api.post('/auth/security/2fa/request', { currentPassword: twoFactorPassword, action });
      setTwoFactorAction(action);
      setTwoFactorPassword('');
      setTwoFactorCode('');
    }, 'Đã gửi mã OTP tới email của bạn');
    setTwoFactorBusy(false);
  };
  const verifyTwoFactorChange = async (event) => {
    event.preventDefault();
    if (twoFactorBusy) return;
    setTwoFactorBusy(true);
    await save(async () => {
      const { data } = await api.post('/auth/security/2fa/verify', { code: twoFactorCode, action: twoFactorAction });
      updateUser({ twoFactorEnabled: data.twoFactorEnabled });
      setTwoFactorAction('');
      setTwoFactorCode('');
      await loadSecurityActivity();
    }, 'Đã cập nhật xác thực hai bước');
    setTwoFactorBusy(false);
  };
  const revokeOtherSessions = () => {
    if (!window.confirm('Đăng xuất tất cả thiết bị khác? Phiên hiện tại vẫn được giữ.')) return;
    return save(async () => {
      const { data } = await api.post('/auth/sessions/revoke-others');
      await Promise.all([loadSessions(), loadSecurityActivity(), loadSecurityRisk()]);
      setMessage(`Đã đăng xuất ${data.revokedSessions} thiết bị khác`);
    }, 'Đã đăng xuất các thiết bị khác');
  };
  const deleteAccount = async () => {
    if (!deletePassword || deleteConfirmation !== 'XOA TAI KHOAN') return;
    await save(async () => {
      await api.delete('/auth/me', { data: { password: deletePassword } });
      endSession();
    }, 'Tài khoản đã bị xóa');
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10">
      <header className="rounded-3xl bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-700 p-6 text-white shadow-lg sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-100">Tài khoản SafeSpend</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Hồ sơ & cài đặt</h1>
        <p className="mt-2 max-w-2xl text-sm text-emerald-50">Quản lý thông tin cá nhân, trải nghiệm ứng dụng và bảo vệ tài khoản của bạn.</p>
        <div className="mt-5 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-white/15 px-3 py-1.5">{user?.emailVerifiedAt ? "✓ Email đã xác thực" : "! Email chưa xác thực"}</span><span className="rounded-full bg-white/15 px-3 py-1.5">{user?.twoFactorEnabled ? "2FA đang bật" : "2FA đang tắt"}</span><span className="rounded-full bg-white/15 px-3 py-1.5">{sessions.length} phiên đăng nhập</span></div>
      </header>
      {import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() && <section className="card p-5">
        <h2 className="font-bold">Liên kết Google</h2>
        {user.googleLinked ? <p className="mt-2 text-sm">Đã liên kết Google. Nếu chưa có mật khẩu SafeSpend, hãy dùng “Quên mật khẩu” trên màn hình đăng nhập để đặt mật khẩu.</p> :
          <><p className="mt-2 text-sm">Chọn tài khoản Google có địa chỉ {user.email} để đăng nhập lần sau.</p>
          <GoogleButton onCredential={async credential => {
            const { data } = await api.post('/auth/google/link', { credential });
            updateUser(data);
          }} /></>}
      </section>}
      {(message || error) && <p role="status" className={`mt-4 rounded-xl p-3 text-sm ${error ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{error || message}</p>}
      <section className="card mt-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6">
        <h2 className="font-bold">Thông tin cá nhân</h2>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          {avatarUrl ? <img src={avatarUrl} alt="Ảnh đại diện" className="h-16 w-16 rounded-full object-cover"/> : <div className="grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-xl font-bold text-emerald-700">{user?.name?.slice(0, 1)}</div>}
          <label className="btn-secondary cursor-pointer">Đổi ảnh<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={uploadAvatar}/></label>
          <div className="text-sm text-slate-500">{user?.email}<div className="mt-1">{user?.emailVerifiedAt ? 'Email đã xác thực' : 'Email chưa xác thực'}</div></div>
        </div>
        <form onSubmit={updateProfile} className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm">Họ và tên<input className="input mt-1 w-full" value={profile.name} onChange={(event) => setProfile((current) => ({ ...current, name: event.target.value }))} minLength={2} maxLength={100} required/></label><label className="text-sm">Số điện thoại<input className="input mt-1 w-full" type="tel" inputMode="tel" autoComplete="tel" placeholder="0912345678 hoặc +84912345678" value={profile.phoneNumber} onChange={(event) => setProfile((current) => ({ ...current, phoneNumber: event.target.value }))} maxLength={20} pattern="(?:\+84|0)(?:3|5|7|8|9)[0-9]{8}" title="Nhập số điện thoại Việt Nam gồm 10 số hoặc bắt đầu bằng +84"/></label><button disabled={savingProfile} className="btn-primary sm:col-span-2 sm:justify-self-start disabled:opacity-60">{savingProfile ? "Đang lưu…" : "Lưu thông tin"}</button></form>
      </section>

      <section className="card mt-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6">
        <h2 className="font-bold">Tùy chỉnh ứng dụng</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm">Giao diện<select className="input mt-1" value={settings.theme} onChange={(event) => changeSettings({ ...settings, theme: event.target.value })}><option value="light">Sáng</option><option value="dark">Tối</option><option value="system">Theo hệ thống</option></select></label>
          <label className="text-sm">Ngôn ngữ<select className="input mt-1" value={settings.language} onChange={(event) => changeSettings({ ...settings, language: event.target.value })}><option value="vi">Tiếng Việt</option><option value="en">English</option></select></label>
          <label className="text-sm">Tiền tệ hiển thị<select className="input mt-1" value={settings.currency} onChange={(event) => changeSettings({ ...settings, currency: event.target.value })}>{['VND','USD','EUR','JPY'].map((currency) => <option key={currency}>{currency}</option>)}</select></label>
          <label className="text-sm">Định dạng ngày<select className="input mt-1" value={settings.dateFormat} onChange={(event) => changeSettings({ ...settings, dateFormat: event.target.value })}>{['dd/MM/yyyy','MM/dd/yyyy','yyyy-MM-dd'].map((format) => <option key={format}>{format}</option>)}</select></label>
        </div>
        <div className="mt-4 flex flex-wrap gap-4">{Object.entries(settings.notificationPreferences).map(([kind, enabled]) => <label key={kind} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={(event) => changeSettings({ ...settings, notificationPreferences: { ...settings.notificationPreferences, [kind]: event.target.checked } })}/>{{ budget: 'Ngân sách', goal: 'Mục tiêu tiết kiệm', debt: 'Khoản nợ', transaction: 'Giao dịch', recurring: 'Giao dịch định kỳ', system: 'Hệ thống', wallet: 'Số dư ví thấp', anomaly: 'Chi tiêu bất thường', weekly: 'Cảnh báo & tổng kết tuần', monthlyReport: 'Báo cáo cuối tháng', daily: 'Nhắc ghi chi tiêu hằng ngày (tùy chọn)' }[kind] || kind}</label>)}</div>
        <button disabled={savingSettings} onClick={saveSettings} className="btn-primary mt-5 disabled:opacity-60">{savingSettings ? "Đang lưu…" : "Lưu cài đặt"}</button>
      </section>

      <section className="card mt-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6">
        <div className="flex items-center justify-between gap-3"><div><h2 className="font-bold">Xác thực hai bước qua email</h2><p className="mt-1 text-xs text-slate-500">Khi bật, hệ thống yêu cầu OTP qua email nếu chưa sử dụng Authenticator.</p></div><span className={user?.twoFactorEnabled ? 'rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700' : 'rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600'}>{user?.twoFactorEnabled ? 'Đang bật' : 'Đang tắt'}</span></div>
        {!twoFactorAction ? (
          <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={event => {
            event.preventDefault();
            requestTwoFactorChange(user.twoFactorEnabled ? 'disable' : 'enable');
          }}>
            <label className="min-w-52 flex-1 text-sm">
              Mật khẩu hiện tại
              <input className="input mt-1" required type="password" autoComplete="current-password"
                value={twoFactorPassword} onChange={event => setTwoFactorPassword(event.target.value)}
                placeholder="Nhập mật khẩu để xác nhận" />
            </label>
            <button className="btn-primary" disabled={twoFactorBusy || !twoFactorPassword}>
              {user.twoFactorEnabled ? 'Tắt xác thực 2 bước' : 'Bật xác thực 2 bước'}
            </button>
          </form>
        ) : (
          <form onSubmit={verifyTwoFactorChange} className="mt-4 flex flex-wrap items-center gap-2">
            <p className="w-full break-words text-sm">Nhập mã gửi đến {user.email} trong 10 phút.</p>
            <input className="input max-w-44" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
              aria-label="Mã OTP 2FA" autoComplete="one-time-code" placeholder="Mã OTP 6 số" value={twoFactorCode}
              onChange={event => setTwoFactorCode(event.target.value.replace(/\D/g, ''))} required />
            <button disabled={twoFactorBusy || twoFactorCode.length !== 6} className="btn-primary">
              Xác nhận {twoFactorAction === 'enable' ? 'bật' : 'tắt'}
            </button>
            <button type="button" className="btn-secondary" disabled={twoFactorBusy}
              onClick={() => { setTwoFactorAction(''); setTwoFactorCode(''); setMessage(''); setError(''); }}>Hủy</button>
          </form>
        )}
      </section>

      <SecurityExperience/>
      {enabled('/notifications')&&<WebPushSettings/>}
      <Onboarding settings/>
      <section className="card mt-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6">
        <h2 className="font-bold">Đổi mật khẩu</h2>
        <form onSubmit={changePassword} className="mt-4 grid gap-3 sm:grid-cols-2">
          <input className="input" type={showPasswords ? "text" : "password"} autoComplete="current-password" placeholder="Mật khẩu hiện tại" value={passwords.currentPassword} onChange={(event) => setPasswords({ ...passwords, currentPassword: event.target.value })} required/>
          <input className="input" type={showPasswords ? "text" : "password"} autoComplete="new-password" minLength={8} maxLength={128} placeholder="Mật khẩu mới (ít nhất 8 ký tự)" value={passwords.newPassword} onChange={(event) => setPasswords({ ...passwords, newPassword: event.target.value })} required/>
          <input className="input" type={showPasswords ? "text" : "password"} autoComplete="new-password" placeholder="Xác nhận mật khẩu mới" value={passwords.confirmPassword} onChange={(event) => setPasswords({ ...passwords, confirmPassword: event.target.value })} required/>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500"><label className="flex items-center gap-2"><input type="checkbox" checked={showPasswords} onChange={(event) => setShowPasswords(event.target.checked)}/> Hiện mật khẩu</label><span className={passwords.newPassword.length >= 8 ? "text-emerald-600" : ""}>Độ dài: {passwords.newPassword.length}/8</span>{passwords.confirmPassword && <span className={passwords.confirmPassword === passwords.newPassword ? "text-emerald-600" : "text-red-600"}>{passwords.confirmPassword === passwords.newPassword ? "Mật khẩu khớp" : "Chưa khớp"}</span>}</div>
          <button disabled={changingPassword} className="btn-primary sm:col-span-2 sm:justify-self-start disabled:opacity-60">{changingPassword ? "Đang cập nhật…" : "Đổi mật khẩu"}</button>
        </form>
      </section>

      <section className="card mt-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-bold">Trung tâm bảo mật · Thiết bị đăng nhập</h2><p className="mt-1 text-xs text-slate-500">{sessions.length} phiên đang hoạt động · Phiên hiện tại được giữ khi đăng xuất thiết bị khác.</p></div>
          {sessions.some((session) => !session.current) && <button onClick={revokeOtherSessions} className="btn-secondary">Đăng xuất thiết bị khác</button>}
        </div>
        <div className="mt-3 divide-y">{sessions.map((session) => <div key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 text-sm">
            <div className="flex flex-wrap items-center gap-2"><p className="break-all font-medium">{session.userAgent || 'Thiết bị không xác định'}</p>{session.current && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">Đang dùng</span>}</div>
            <p className="mt-1 text-xs text-slate-500">IP: {session.ipAddress || 'Không xác định'} · Đăng nhập: {new Date(session.createdAt).toLocaleString('vi-VN')}</p>
            <p className="mt-1 text-xs text-slate-400">Phiên hết hạn: {new Date(session.expiresAt).toLocaleString('vi-VN')}</p>
          </div>
          {session.current ? <button onClick={() => logout()} className="btn-secondary">Đăng xuất</button> : <button onClick={() => revokeSession(session.id)} className="btn-secondary">Thu hồi thiết bị</button>}
        </div>)}
        {!sessions.length && <p className="py-3 text-sm text-slate-500">Không có phiên đăng nhập đang hoạt động.</p>}</div>
      </section>

      <section className="card mt-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">Hoạt động bảo mật gần đây</h2>
          <button onClick={() => save(async () => { await Promise.all([loadSecurityActivity(), loadSecurityRisk()]); }, 'Đã cập nhật hoạt động bảo mật')} className="btn-secondary">Làm mới</button>
        </div>
        <p className="mt-1 text-xs text-slate-500">SafeSpend ghi nhận lần đăng nhập, thiết bị/IP mới và các lần nhập sai mật khẩu. IP có thể thay đổi theo mạng; cảnh báo là tín hiệu cần kiểm tra, không phải kết luận bị xâm nhập.</p>
        {securityRisk && <div className={`mt-3 rounded-xl p-3 text-sm ${securityRisk.highRisk ? 'bg-amber-50 text-amber-800' : 'bg-slate-50 text-slate-700'}`}>
          <p className="font-semibold">{securityRisk.highRisk ? 'Cần kiểm tra bảo mật' : 'Tổng quan rủi ro đăng nhập'}</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3"><div><strong>{securityRisk.failedAttempts24h}</strong><p className="text-xs">Lần nhập sai / 24h</p></div><div><strong>{securityRisk.distinctFailureIps24h}</strong><p className="text-xs">IP nhập sai</p></div><div><strong>{securityRisk.unfamiliarLogins30d}</strong><p className="text-xs">Thiết bị/IP lạ / 30 ngày</p></div><div><strong>{securityRisk.unusualTimeEvents30d || 0}</strong><p className="text-xs">Khung giờ lạ / 30 ngày</p></div></div>
          {securityRisk.unusualLoginTime && <p className="mt-2 rounded-lg bg-amber-100 p-2 text-xs font-medium">Lượt đăng nhập gần nhất lúc {String(securityRisk.latestLoginHourUtc).padStart(2, '0')}:00 UTC chưa có trong lịch sử 90 ngày.</p>}
          <p className="mt-2 text-xs">{securityRisk.message}</p>
          <p className="mt-1 text-[11px] text-slate-500">Phân tích giờ dùng UTC và cần tối thiểu 5 lần đăng nhập trước; không tự khóa tài khoản.</p>
        </div>}
        <div className="mt-3 divide-y">
          {securityActivity.length ? securityActivity.slice(0, showAllActivity ? securityActivity.length : 5).map((event) => <div key={event.id} className="py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className={event.newDevice || event.newIp || event.failed || event.action?.includes('password') ? 'font-semibold text-amber-700' : 'font-medium'}>{event.failed ? 'Đăng nhập thất bại' : event.newDevice ? 'Đăng nhập từ thiết bị mới' : event.newIp ? 'Đăng nhập từ IP mới' : event.unusualLoginTime ? 'Đăng nhập vào khung giờ bất thường' : event.action === 'security.password_changed' ? 'Đã đổi mật khẩu' : event.action === 'security.password_reset' ? 'Đã đặt lại mật khẩu' : event.action === 'security.profile_name_changed' ? 'Đã thay đổi tên hồ sơ' : event.action === 'security.session_revoked' ? 'Đã thu hồi phiên đăng nhập' : event.action === 'security.sessions_revoked_others' ? 'Đã đăng xuất thiết bị khác' : event.action === 'security.two_factor_enabled' ? 'Đã bật xác thực hai bước' : event.action === 'security.two_factor_disabled' ? 'Đã tắt xác thực hai bước' : 'Đăng nhập tài khoản'}</span>
              {event.current && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">Phiên hiện tại</span>}
            </div>
            <p className="mt-1 text-xs text-slate-500">{new Date(event.createdAt).toLocaleString('vi-VN')} · IP: {event.ipAddress || 'Không xác định'}</p>
            <p className="mt-1 break-words text-xs text-slate-400">{event.userAgent || 'Không có thông tin trình duyệt'}</p>
          </div>) : <p className="py-3 text-sm text-slate-500">Chưa có hoạt động bảo mật được ghi nhận.</p>}
          {securityActivity.length > 5 && <button className="mt-3 text-sm font-semibold text-emerald-700 hover:underline" onClick={() => setShowAllActivity((value) => !value)}>{showAllActivity ? "Thu gọn" : `Xem tất cả (${securityActivity.length})`}</button>}
        </div>
      </section>

      <section className="card mt-5 border border-red-200 bg-red-50/40 dark:border-red-900 dark:bg-red-950/20">
        <h2 className="font-bold text-red-700">⚠ Vùng nguy hiểm</h2>
        <p className="mt-2 text-sm text-slate-500">Xóa vĩnh viễn tài khoản và dữ liệu liên quan. Thao tác không thể hoàn tác.</p>
        <button onClick={() => setDeleteDialogOpen(true)} className="btn mt-4 bg-red-600 text-white hover:bg-red-700">Xóa tài khoản</button>
      </section>
      {deleteDialogOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"><div role="dialog" aria-modal="true" aria-labelledby="delete-account-title" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900"><h3 id="delete-account-title" className="font-bold text-red-700">Xóa tài khoản vĩnh viễn</h3><p className="mt-2 text-sm text-slate-500">Nhập lại mật khẩu và cụm từ xác nhận để tiếp tục.</p><label className="mt-4 block text-sm">Mật khẩu hiện tại<input className="input mt-1 w-full" type="password" autoComplete="current-password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} /></label><label className="mt-3 block text-sm">Nhập XOA TAI KHOAN<input className="input mt-1 w-full" value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} /></label><div className="mt-5 flex justify-end gap-2"><button className="btn-secondary" onClick={() => setDeleteDialogOpen(false)}>Hủy</button><button disabled={!deletePassword || deleteConfirmation !== 'XOA TAI KHOAN'} className="btn bg-red-600 text-white disabled:opacity-40" onClick={deleteAccount}>Xóa vĩnh viễn</button></div></div></div>}
    </div>
  );
}
