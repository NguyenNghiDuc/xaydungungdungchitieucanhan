import { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

export default function Admin() {
  const { user } = useAuth();
  const [dashboard, setDashboard] = useState(null);
  const [users, setUsers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [logs, setLogs] = useState([]);
  const [model, setModel] = useState('qwen2.5:3b');
  const [broadcast, setBroadcast] = useState({ title: '', body: '' });
  const [category, setCategory] = useState({ name: '', type: 'expense', icon: 'category', color: '#10b981' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = async () => {
    try {
      const [stats, userList, categoryList, audit, settings] = await Promise.all([
        api.get('/admin/dashboard'), api.get('/admin/users'), api.get('/admin/default-categories'),
        api.get('/admin/audit-logs'), api.get('/admin/settings')
      ]);
      setDashboard(stats.data); setUsers(userList.data.items); setCategories(categoryList.data); setLogs(audit.data); setModel(settings.data.aiModel);
    } catch (failure) { setError(failure.response?.data?.message || 'Không thể tải trang quản trị'); }
  };
  useEffect(() => { if (user?.role === 'admin') load(); }, [user?.role]);

  if (user?.role !== 'admin') return <div className="card"><h1 className="font-bold">Không có quyền truy cập</h1><p className="mt-2 text-sm text-slate-500">Chỉ tài khoản quản trị mới xem được trang này.</p></div>;
  const action = async (call, success) => {
    setError(''); setMessage('');
    try { await call(); setMessage(success); await load(); }
    catch (failure) { setError(failure.response?.data?.message || 'Thao tác thất bại'); }
  };

  return <div className="space-y-5">
    <div><p className="text-sm text-slate-500">Quản trị hệ thống</p><h1 className="mt-1 text-2xl font-bold">Admin dashboard</h1></div>
    {(error || message) && <p role="status" className={`rounded-xl p-3 text-sm ${error ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{error || message}</p>}
    {dashboard && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[['Người dùng',dashboard.users],['Đang hoạt động',dashboard.activeUsers],['Đang khóa',dashboard.lockedUsers],['Giao dịch',dashboard.transactions]].map(([label,value])=><div className="card" key={label}><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold">{value}</p></div>)}</div>}
    <section className="card"><h2 className="font-bold">Quản lý người dùng</h2><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-slate-400"><tr><th className="py-2">Tên</th><th>Email</th><th>Quyền</th><th>Trạng thái</th><th></th></tr></thead><tbody>{users.map((item)=><tr className="border-t" key={item.id}><td className="py-3">{item.name}</td><td>{item.email}</td><td>{item.role}</td><td>{item.status}</td><td><button className="btn-secondary" disabled={item.id===user.id} onClick={()=>action(()=>api.patch(`/admin/users/${item.id}/status`,{status:item.status==='locked'?'active':'locked'}),'Đã cập nhật tài khoản')}>{item.status==='locked'?'Mở khóa':'Khóa tài khoản'}</button></td></tr>)}</tbody></table></div></section>
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="card"><h2 className="font-bold">Danh mục mặc định</h2><form className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={(event)=>{event.preventDefault();action(()=>api.post('/admin/default-categories',category),'Đã thêm danh mục mặc định')}}><input className="input" placeholder="Tên danh mục" value={category.name} onChange={(event)=>setCategory({...category,name:event.target.value})} required/><select className="input" value={category.type} onChange={(event)=>setCategory({...category,type:event.target.value})}><option value="expense">Chi tiêu</option><option value="income">Thu nhập</option></select><input className="input" placeholder="Tên icon" value={category.icon} onChange={(event)=>setCategory({...category,icon:event.target.value})}/><input className="input h-11" type="color" value={category.color} onChange={(event)=>setCategory({...category,color:event.target.value})}/><button className="btn-primary sm:col-span-2">Thêm danh mục</button></form><div className="mt-4 max-h-56 divide-y overflow-y-auto">{categories.map((item)=><div key={item.id} className="flex items-center justify-between py-2 text-sm"><span>{item.name} · {item.type} {item.isActive?'':'(tắt)'}</span><button className="btn-secondary" onClick={()=>action(()=>api.put(`/admin/default-categories/${item.id}`,{isActive:!item.isActive}),'Đã cập nhật danh mục')}>{item.isActive?'Tắt':'Bật'}</button></div>)}</div></section>
      <section className="card"><h2 className="font-bold">Cấu hình AI</h2><label className="label mt-4">Tên model Ollama</label><input className="input" value={model} onChange={(event)=>setModel(event.target.value)} maxLength={100}/><button className="btn-primary mt-3" onClick={()=>action(()=>api.put('/admin/settings',{aiModel:model}),'Đã cập nhật model')}>Lưu model</button><form className="mt-8 border-t pt-5" onSubmit={(event)=>{event.preventDefault();action(()=>api.post('/admin/notifications',broadcast),'Đã gửi thông báo hệ thống')}}><h3 className="font-semibold">Thông báo toàn hệ thống</h3><input className="input mt-3" placeholder="Tiêu đề" value={broadcast.title} onChange={(event)=>setBroadcast({...broadcast,title:event.target.value})} required/><textarea className="input mt-3" rows={3} placeholder="Nội dung" value={broadcast.body} onChange={(event)=>setBroadcast({...broadcast,body:event.target.value})} required/><button className="btn-secondary mt-3">Gửi cho người dùng đang hoạt động</button></form></section>
    </div>
    <section className="card"><h2 className="font-bold">Audit log</h2><div className="mt-3 max-h-72 overflow-y-auto divide-y">{logs.map((log)=><div key={log.id} className="py-2 text-sm"><b>{log.action}</b><span className="ml-2 text-slate-500">{log.actor?.email || 'system'} · {new Date(log.createdAt).toLocaleString('vi-VN')}</span></div>)}{!logs.length&&<p className="py-6 text-sm text-slate-400">Chưa có sự kiện quản trị.</p>}</div></section>
  </div>;
}
