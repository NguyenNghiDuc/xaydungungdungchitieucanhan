import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import '../styles/Admin.css';

const date = (value) => value ? new Date(value).toLocaleString('vi-VN') : '—';
const Stat = ({ label, value, hint }) => <div className="card"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold">{value ?? '—'}</p>{hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}</div>;

export default function Admin() {
  const { user } = useAuth();
  const [dashboard, setDashboard] = useState(null);
  const [users, setUsers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [logs, setLogs] = useState([]);
  const [detail, setDetail] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [logPage, setLogPage] = useState(1);
  const [logTotalPages, setLogTotalPages] = useState(1);
  const [logAction, setLogAction] = useState('');
  const [logActor, setLogActor] = useState('');
  const [logTargetType, setLogTargetType] = useState('');
  const [logTargetId, setLogTargetId] = useState('');
  const [logFrom, setLogFrom] = useState('');
  const [logTo, setLogTo] = useState('');
  const [model, setModel] = useState('');
  const [modelManagedByEnvironment, setModelManagedByEnvironment] = useState(false);
  const [broadcast, setBroadcast] = useState({ title: '', body: '' });
  const [category, setCategory] = useState({ name: '', type: 'expense', icon: 'category', color: '#10b981' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const loadDashboard = useCallback(async () => {
    const [stats, categoryList, settings] = await Promise.all([api.get('/admin/dashboard'), api.get('/admin/default-categories'), api.get('/admin/settings')]);
    setDashboard(stats.data); setCategories(categoryList.data); setModel(settings.data.aiModel || ''); setModelManagedByEnvironment(settings.data.aiModelEditable === false);
  }, []);
  const loadUsers = useCallback(async () => {
    const params = { page, limit: 15, ...(search.trim() ? { search: search.trim() } : {}), ...(status ? { status } : {}), ...(role ? { role } : {}) };
    const response = await api.get('/admin/users', { params });
    setUsers(response.data.items); setTotalPages(Math.max(1, response.data.totalPages));
  }, [page, search, status, role]);
  const loadLogs = useCallback(async () => {
    const params = {
      page: logPage,
      limit: 15,
      ...(logAction.trim() ? { action: logAction.trim() } : {}),
      ...(logActor.trim() ? { actor: logActor.trim() } : {}),
      ...(logTargetType.trim() ? { targetType: logTargetType.trim() } : {}),
      ...(logTargetId.trim() ? { targetId: logTargetId.trim() } : {}),
      ...(logFrom ? { from: new Date(`${logFrom}T00:00:00.000Z`).toISOString() } : {}),
      ...(logTo ? { to: new Date(new Date(`${logTo}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000 - 1).toISOString() } : {})
    };
    const response = await api.get('/admin/audit-logs', { params });
    setLogs(response.data.items); setLogTotalPages(Math.max(1, response.data.totalPages));
  }, [logPage, logAction, logActor, logTargetType, logTargetId, logFrom, logTo]);

  useEffect(() => {
    if (user?.role !== 'admin') return;
    setLoading(true); setError('');
    Promise.all([loadDashboard(), loadUsers(), loadLogs()]).catch((failure) => setError(failure.response?.data?.message || 'Không thể tải dữ liệu quản trị')).finally(() => setLoading(false));
  }, [user?.role, loadDashboard, loadUsers, loadLogs]);

  const action = async (call, success) => {
    setError(''); setMessage('');
    try { await call(); setMessage(success); await Promise.all([loadDashboard(), loadUsers(), loadLogs(), ...(detail?.id ? [openDetail(detail.id)] : [])]); }
    catch (failure) { setError(failure.response?.data?.message || 'Thao tác thất bại'); }
  };
  const openDetail = async (id) => {
    setError('');
    try { const response = await api.get(`/admin/users/${id}`); setDetail(response.data); }
    catch (failure) { setError(failure.response?.data?.message || 'Không tải được chi tiết người dùng'); }
  };

  if (user?.role !== 'admin') return <div className="card"><h1 className="font-bold">Không có quyền truy cập</h1><p className="mt-2 text-sm text-slate-500">Chỉ tài khoản quản trị mới xem được trang này.</p></div>;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm text-slate-500">Quản trị hệ thống</p><h1 className="mt-1 text-2xl font-bold">Admin dashboard</h1><p className="mt-1 text-sm text-slate-500">Quản lý tài khoản, cấu hình và hoạt động hệ thống.</p></div><button className="btn-secondary" onClick={() => { setLoading(true); Promise.all([loadDashboard(),loadUsers(),loadLogs()]).catch(e=>setError(e.response?.data?.message||'Không thể làm mới')).finally(()=>setLoading(false)); }}>{loading ? 'Đang tải…' : 'Làm mới dữ liệu'}</button></div>
    {(error || message) && <p role="status" className={`rounded-xl p-3 text-sm ${error ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{error || message}</p>}
    {dashboard && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"><Stat label="Tổng người dùng" value={dashboard.users}/><Stat label="Đang hoạt động" value={dashboard.activeUsers}/><Stat label="Đang khóa" value={dashboard.lockedUsers}/><Stat label="Quản trị viên" value={dashboard.admins}/><Stat label="Giao dịch" value={dashboard.transactions}/></div>}
    {dashboard && <div className="grid gap-5 lg:grid-cols-2">
      <section className="card"><h2 className="font-bold">Người dùng mới</h2><div className="mt-3 divide-y">{dashboard.recentUsers?.map(item=><div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div><p className="font-semibold">{item.name}</p><p className="text-xs text-slate-500">{item.email}</p></div><div className="text-right"><p>{item.role==='admin'?'Quản trị':'Người dùng'}</p><p className="text-xs text-slate-500">{date(item.createdAt)}</p></div></div>)}{!dashboard.recentUsers?.length&&<p className="py-5 text-sm text-slate-500">Chưa có người dùng.</p>}</div></section>
      <section className="card"><h2 className="font-bold">Hoạt động gần đây</h2><div className="mt-3 divide-y">{dashboard.recentActivity?.map(item=><div key={item.id} className="py-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><b>{item.action}</b><span className="text-xs text-slate-500">{date(item.createdAt)}</span></div><p className="mt-1 text-xs text-slate-500">{item.actor?.email||'system'} · {item.targetType||'—'} {item.targetId||''}</p></div>)}{!dashboard.recentActivity?.length&&<p className="py-5 text-sm text-slate-500">Chưa có hoạt động quản trị.</p>}</div></section>
    </div>}

    <section className="card"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Quản lý người dùng</h2><span className="text-xs text-slate-500">Tìm kiếm, lọc, phân quyền và xem chi tiết</span></div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><input className="input" placeholder="Tìm tên hoặc email…" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/><select className="input" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">Mọi trạng thái</option><option value="active">Đang hoạt động</option><option value="locked">Đã khóa</option></select><select className="input" value={role} onChange={e=>{setRole(e.target.value);setPage(1);}}><option value="">Mọi quyền</option><option value="user">Người dùng</option><option value="admin">Quản trị viên</option></select><button className="btn-secondary" onClick={()=>{setSearch('');setStatus('');setRole('');setPage(1);}}>Xóa bộ lọc</button></div>
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Người dùng</th><th className="p-3">Quyền</th><th className="p-3">Trạng thái</th><th className="p-3">Giao dịch</th><th className="p-3">Ngày tạo</th><th className="p-3">Thao tác</th></tr></thead><tbody>{users.map(item=><tr className="border-t" key={item.id}><td className="p-3"><p className="font-semibold">{item.name}</p><p className="text-xs text-slate-500">{item.email}</p><button className="mt-1 text-xs font-semibold text-emerald-700 underline" onClick={()=>openDetail(item.id)}>Xem chi tiết</button></td><td className="p-3">{item.role==='admin'?'Quản trị':'Người dùng'}</td><td className="p-3"><span className={`rounded-full px-2 py-1 text-xs ${item.status==='active'?'bg-emerald-50 text-emerald-700':'bg-red-50 text-red-700'}`}>{item.status==='active'?'Hoạt động':'Đã khóa'}</span></td><td className="p-3">{item._count?.transactions ?? 0}</td><td className="p-3">{date(item.createdAt)}</td><td className="p-3"><div className="flex gap-2"><button className="btn-secondary" disabled={item.id===user.id} onClick={()=>action(()=>api.patch(`/admin/users/${item.id}/status`,{status:item.status==='locked'?'active':'locked'}),item.status==='locked'?'Đã mở khóa tài khoản':'Đã khóa tài khoản')}>{item.status==='locked'?'Mở khóa':'Khóa'}</button><button className="btn-secondary" disabled={item.id===user.id} onClick={()=>{const next=item.role==='admin'?'user':'admin';if(window.confirm(`Xác nhận ${next==='admin'?'cấp':'hạ'} quyền tài khoản ${item.email}?`)) action(()=>api.patch(`/admin/users/${item.id}/role`,{role:next}),'Đã cập nhật quyền tài khoản');}}>{item.role==='admin'?'Hạ quyền':'Cấp admin'}</button></div></td></tr>)}</tbody></table>{!users.length&&<p className="py-8 text-center text-sm text-slate-500">Không tìm thấy người dùng phù hợp.</p>}</div>
      <div className="mt-4 flex items-center justify-between text-sm"><span className="text-slate-500">Trang {page}/{totalPages}</span><div className="flex gap-2"><button className="btn-secondary" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Trước</button><button className="btn-secondary" disabled={page>=totalPages} onClick={()=>setPage(p=>p+1)}>Sau</button></div></div>
    </section>

    {detail && <section className="card"><div className="flex items-center justify-between"><h2 className="font-bold">Chi tiết người dùng</h2><button className="btn-secondary" onClick={()=>setDetail(null)}>Đóng</button></div><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Stat label="Họ tên" value={detail.name}/><Stat label="Email" value={detail.email}/><Stat label="Vai trò" value={detail.role}/><Stat label="Trạng thái" value={detail.status}/><Stat label="Ví" value={detail._count.wallets}/><Stat label="Giao dịch" value={detail._count.transactions}/><Stat label="Ngân sách" value={detail._count.budgets}/><Stat label="Mục tiêu" value={detail._count.savingGoals}/></div><p className="mt-3 text-sm text-slate-500">Tạo: {date(detail.createdAt)} · Email xác thực: {detail.emailVerifiedAt?date(detail.emailVerifiedAt):'Chưa xác thực'} · Phiên đăng nhập: {detail._count.sessions}</p><h3 className="mt-5 font-semibold">10 phiên gần nhất</h3><div className="mt-2 space-y-2">{detail.sessions.map(session=><div key={session.id} className="rounded-lg bg-slate-50 p-3 text-xs"><p className="font-medium">{session.userAgent||'Không rõ thiết bị'}</p><p className="mt-1 text-slate-500">{session.ipAddress||'Không rõ IP'} · Tạo {date(session.createdAt)} · {session.revokedAt?'Đã thu hồi':'Còn hiệu lực đến '+date(session.expiresAt)}</p></div>)}</div></section>}

    <div className="grid gap-5 lg:grid-cols-2">
      <section className="card"><h2 className="font-bold">Danh mục mặc định</h2><form className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();action(()=>api.post('/admin/default-categories',category),'Đã thêm danh mục mặc định');setCategory({name:'',type:'expense',icon:'category',color:'#10b981'});}}><input className="input" placeholder="Tên danh mục" value={category.name} onChange={e=>setCategory({...category,name:e.target.value})} required/><select className="input" value={category.type} onChange={e=>setCategory({...category,type:e.target.value})}><option value="expense">Chi tiêu</option><option value="income">Thu nhập</option></select><input className="input" placeholder="Tên icon" value={category.icon} onChange={e=>setCategory({...category,icon:e.target.value})}/><input className="input h-11" type="color" value={category.color} onChange={e=>setCategory({...category,color:e.target.value})}/><button className="btn-primary sm:col-span-2">Thêm danh mục</button></form><div className="mt-4 max-h-72 divide-y overflow-y-auto">{categories.map(item=><div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span>{item.name} · {item.type} {item.isActive?'':'(đã tắt)'}</span><div className="flex gap-2"><button className="btn-secondary" onClick={()=>{const name=window.prompt('Tên danh mục',item.name);if(name?.trim())action(()=>api.put(`/admin/default-categories/${item.id}`,{name:name.trim()}),'Đã đổi tên danh mục');}}>Sửa tên</button><button className="btn-secondary" onClick={()=>action(()=>api.put(`/admin/default-categories/${item.id}`,{isActive:!item.isActive}),item.isActive?'Đã tắt danh mục':'Đã bật danh mục')}>{item.isActive?'Tắt':'Bật'}</button></div></div>)}</div></section>
      <section className="card"><h2 className="font-bold">Cấu hình AI</h2><label className="label mt-4">Tên model Ollama</label><input className="input" value={model} onChange={e=>setModel(e.target.value)} maxLength={100} disabled={modelManagedByEnvironment}/>{modelManagedByEnvironment && <p className="mt-2 text-xs text-slate-500">Model được quản lý bởi biến môi trường OLLAMA_MODEL. Đổi giá trị trong .env rồi chạy lại ollama-model-init và backend để thay model.</p>}<button className="btn-primary mt-3" disabled={modelManagedByEnvironment || !model.trim()} onClick={()=>action(()=>api.put('/admin/settings',{aiModel:model}),'Đã cập nhật model')}>Lưu model</button><form className="mt-8 border-t pt-5" onSubmit={e=>{e.preventDefault();if(window.confirm('Gửi thông báo này đến toàn bộ người dùng đang hoạt động?'))action(()=>api.post('/admin/notifications',broadcast),'Đã gửi thông báo hệ thống');}}><h3 className="font-semibold">Thông báo toàn hệ thống</h3><input className="input mt-3" placeholder="Tiêu đề" value={broadcast.title} onChange={e=>setBroadcast({...broadcast,title:e.target.value})} required maxLength={180}/><textarea className="input mt-3" rows={3} placeholder="Nội dung" value={broadcast.body} onChange={e=>setBroadcast({...broadcast,body:e.target.value})} required maxLength={1000}/><button className="btn-secondary mt-3">Gửi cho người dùng đang hoạt động</button></form></section>
    </div>
    <section className="card"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Nhật ký quản trị</h2><button className="btn-secondary" onClick={()=>{setLogAction('');setLogActor('');setLogTargetType('');setLogTargetId('');setLogFrom('');setLogTo('');setLogPage(1);}}>Xóa bộ lọc</button></div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <input className="input" placeholder="Hành động" value={logAction} onChange={e=>{setLogAction(e.target.value);setLogPage(1);}}/>
        <input className="input" placeholder="Email hoặc tên quản trị viên" value={logActor} onChange={e=>{setLogActor(e.target.value);setLogPage(1);}}/>
        <input className="input" placeholder="Loại đối tượng" value={logTargetType} onChange={e=>{setLogTargetType(e.target.value);setLogPage(1);}}/>
        <input className="input" placeholder="ID đối tượng" value={logTargetId} onChange={e=>{setLogTargetId(e.target.value);setLogPage(1);}}/>
        <label className="text-xs text-slate-500">Từ ngày<input className="input mt-1" type="date" value={logFrom} max={logTo || undefined} onChange={e=>{setLogFrom(e.target.value);setLogPage(1);}}/></label>
        <label className="text-xs text-slate-500">Đến ngày<input className="input mt-1" type="date" value={logTo} min={logFrom || undefined} onChange={e=>{setLogTo(e.target.value);setLogPage(1);}}/></label>
      </div>
      <div className="mt-3 max-h-80 divide-y overflow-y-auto">{logs.map(log=><div key={log.id} className="py-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><b>{log.action}</b><span className="text-xs text-slate-500">{date(log.createdAt)}</span></div><p className="mt-1 text-xs text-slate-500">{log.actor?.email||'system'} · {log.targetType||'—'} {log.targetId||''}</p>{log.metadata&&<pre className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-400">{JSON.stringify(log.metadata)}</pre>}</div>)}{!logs.length&&<p className="py-6 text-sm text-slate-400">Chưa có sự kiện quản trị.</p>}</div><div className="mt-3 flex items-center justify-between text-sm"><span className="text-slate-500">Trang {logPage}/{logTotalPages}</span><div className="flex gap-2"><button className="btn-secondary" disabled={logPage<=1} onClick={()=>setLogPage(p=>p-1)}>Trước</button><button className="btn-secondary" disabled={logPage>=logTotalPages} onClick={()=>setLogPage(p=>p+1)}>Sau</button></div></div></section>
  </div>;
}
