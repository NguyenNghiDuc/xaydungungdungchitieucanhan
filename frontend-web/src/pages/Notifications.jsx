import { useEffect, useState } from 'react';
import { Bell, Check, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSite } from '../contexts/Site';
import { api } from '../services/api';
import '../styles/Notifications.css';

export default function Notifications() {
  const { enabled } = useSite();
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const load = () => api.get('/notifications').then(({ data }) => setItems(data)).catch((failure) => setError(failure.response?.data?.message || 'Không thể tải thông báo'));
  useEffect(() => { load(); }, []);
  const markRead = async (id) => {
    try { await api.patch(`/notifications/${id}/read`); await load(); }
    catch (failure) { setError(failure.response?.data?.message || 'Không thể cập nhật thông báo'); }
  };
  const markAll = async () => {
    try { await api.patch('/notifications/read-all'); await load(); }
    catch (failure) { setError(failure.response?.data?.message || 'Không thể cập nhật thông báo'); }
  };
  const remove = async (id) => {
    try { await api.delete(`/notifications/${id}`); await load(); }
    catch (failure) { setError(failure.response?.data?.message || 'Không thể xóa thông báo'); }
  };
  const unread = items.filter((item) => !item.readAt).length;
  const kindLabel = { budget: 'Ngân sách', goal: 'Mục tiêu', debt: 'Khoản nợ', transaction: 'Giao dịch', recurring: 'Định kỳ', system: 'Hệ thống', wallet: 'Số dư ví', anomaly: 'Chi tiêu bất thường', weekly: 'Tài chính tuần', daily: 'Nhắc hằng ngày', monthlyReport: 'Báo cáo cuối tháng' };
  return <div className="mx-auto max-w-4xl">
    <div className="flex items-center justify-between"><div><p className="text-sm text-slate-500">{unread} thông báo chưa đọc</p><h1 className="mt-1 text-2xl font-bold">Thông báo</h1></div><button onClick={markAll} disabled={!unread} className="btn-secondary"><Check size={17}/>Đánh dấu đã đọc</button></div>
    {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <div className="card mt-5 divide-y">{items.map((item) => <article key={item.id} className={`flex items-start gap-3 py-4 ${item.readAt ? 'opacity-70' : ''}`}><div className={`mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-xl ${item.readAt ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-700'}`}><Bell size={18}/></div><div className="min-w-0 flex-1"><h2 className="font-semibold">{item.title}</h2><p className="mt-1 text-sm text-slate-600">{item.body}</p>{item.kind === "monthlyReport" && enabled("/reports") && <Link className="mt-2 inline-block text-sm font-semibold text-emerald-700" to="/reports#monthly-summaries">Xem báo cáo →</Link>}<p className="mt-2 text-xs text-slate-400">{new Date(item.createdAt).toLocaleString('vi-VN')} · {kindLabel[item.kind] || item.kind}</p></div><div className="flex shrink-0 gap-2">{!item.readAt && <button onClick={() => markRead(item.id)} className="text-emerald-600" aria-label="Đánh dấu đã đọc"><Check size={18}/></button>}<button onClick={() => remove(item.id)} className="text-slate-400 hover:text-red-500" aria-label="Xóa thông báo"><Trash2 size={18}/></button></div></article>)}{!items.length && <p className="py-12 text-center text-sm text-slate-400">Bạn chưa có thông báo.</p>}</div>
  </div>;
}
