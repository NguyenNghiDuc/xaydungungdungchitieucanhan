import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { LifeBuoy, RefreshCw, Send } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

const labels = { open: 'Chờ hỗ trợ', replied: 'Đã phản hồi', closed: 'Đã đóng' };
const date = value => new Date(value).toLocaleString('vi-VN');
const problem = err => err.response?.data?.message || 'Không thể kết nối với trung tâm hỗ trợ.';

export default function Support({ managing = false }) {
  const { user } = useAuth();
  const staff = ['admin', 'operator', 'support'].includes(user.role);
  const [inbox, setInbox] = useState(managing ? 'unassigned' : staff ? 'team' : 'mine');
  const [team, setTeam] = useState(null);
  const [notice, setNotice] = useState('');
  const [page, setPage] = useState(1);
  const [list, setList] = useState(null);
  const [selected, select] = useState('');
  const [ticket, setTicket] = useState(null);
  const [version, refresh] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setError('');
    setList(null);
    api.get('/tickets', { params: { inbox, page } })
      .then(({ data }) => { if (active) setList(data); })
      .catch(err => { if (active) setError(problem(err)); });
    return () => { active = false; };
  }, [page, inbox, version]);

  useEffect(() => {
    if (!managing) return;
    let active = true;
    api.get('/admin/support-team')
      .then(({data})=>{if(active) setTeam(data);})
      .catch(err=>{if(active) setError(problem(err));});
    return ()=>{active=false;};
  },[managing,version]);

  useEffect(() => {
    let active = true;
    setTicket(null);
    if (selected) api.get('/tickets/' + selected)
      .then(({ data }) => { if (active) setTicket(data); })
      .catch(err => { if (active) setError(problem(err)); });
    return () => { active = false; };
  }, [selected, version]);

  async function assign(event) {
    event.preventDefault();
    const assigneeId = event.currentTarget.elements.assigneeId.value || null;
    if (!ticket || ticket.assigneeId === assigneeId || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.patch('/admin/tickets/' + ticket.id + '/assignment', {
        assigneeId, expectedAssigneeId: ticket.assigneeId
      });
      setNotice(assigneeId ? 'Đã phân công và thông báo cho nhân viên.' : 'Đã đưa yêu cầu về hàng chờ.');
      refresh(n=>n+1);
    } catch(err) { setError(problem(err)); }
    finally {setBusy(false);}
  }

  async function submit(payload) {
    setBusy(true);
    setError('');
    try {
      if (selected) await api.patch('/tickets/' + selected, payload);
      else {
        const { data } = await api.post('/tickets', payload);
        select(data.id);
        setInbox('mine');
      }
      setPage(1);
      refresh(n => n + 1);
    } catch (err) { setError(problem(err)); }
    finally { setBusy(false); }
  }

  return <div className="space-y-5">
    {managing ? <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Phân công hỗ trợ</h1>
          <p className="mt-1 text-sm text-slate-500">Chọn yêu cầu để giao việc, đổi nhân viên hoặc thu hồi phân công.</p>
        </div>
        <Link className="btn-secondary" to="/admin/users">Quản lý nhân viên</Link>
      </header>
      {team && <section className="card space-y-3">
        <div className="flex flex-wrap justify-between gap-2">
          <h2 className="font-bold">Đang xử lý · {team.staff.length} nhân viên</h2>
          <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">{team.unassigned} chưa phân công</span>
        </div>
        <p className="text-sm text-slate-500">Nhân viên hỗ trợ và vận hành có tài khoản đang hoạt động, đã xác minh email. Số bên cạnh là yêu cầu chưa đóng.</p>
        <div className="grid max-h-60 gap-2 overflow-auto sm:grid-cols-2 xl:grid-cols-3">
          {team.staff.map(person=><div key={person.id} className="flex min-w-0 items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <div className="min-w-0"><p className="truncate font-semibold">{person.name}</p>
              <p className="break-all text-xs text-slate-500">{person.email}</p>
              <small>{person.role === 'operator' ? 'Vận hành' : 'Hỗ trợ'}</small></div>
            <strong className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-800">{person.workload}</strong>
          </div>)}
        </div>
        {!team.staff.length && <p className="text-sm">Vào Quản lý nhân viên để cấp vai trò Hỗ trợ cho tài khoản đã xác minh.</p>}
      </section>}
    </> : <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-2 text-2xl font-bold"><LifeBuoy className="text-emerald-600" />Trung tâm hỗ trợ</h1>
      <button className="btn-primary" disabled={busy} onClick={() => { select(''); setInbox('mine'); setPage(1); }}>Tạo yêu cầu</button>
      {user.role === 'admin' && <Link className="btn-secondary" to="/admin/support">Phân công hỗ trợ</Link>}
    </header>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {error && <p role="alert" className="text-red-600">{error}</p>}
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(260px,1fr)_2fr]">
      <section className="card min-w-0 space-y-4">
        <div className="flex items-center justify-between gap-2">
          {staff ? <select aria-label="Hộp thư" className="input" value={inbox} disabled={busy} onChange={e => {
            setInbox(e.target.value); setPage(1); select(''); setNotice('');
          }}><option value="team">{user.role==='admin'?'Tất cả yêu cầu':'Hộp thư hỗ trợ'}</option>
          <option value="unassigned">Chưa phân công</option>
          {user.role!=='admin' && <option value="assigned">Được giao cho tôi</option>}
          {!managing && <option value="mine">Tôi đã gửi</option>}</select> : <h2 className="font-bold">Yêu cầu của tôi</h2>}
          <button aria-label="Làm mới" className="p-2" disabled={busy} onClick={() => refresh(n => n + 1)}><RefreshCw size={17} /></button>
        </div>
        {!list && !error && <p>Đang tải…</p>}
        {list?.items.length === 0 && <p className="text-sm text-slate-500">Chưa có yêu cầu nào.</p>}
        {list?.items.map(item => <button key={item.id} disabled={busy} onClick={() => {select(item.id);setNotice('');}}
          className={'block w-full break-words rounded-xl border p-3 text-left text-sm ' + (selected === item.id ? 'border-emerald-600 bg-emerald-50 text-emerald-950' : 'border-slate-200')}>
          <strong>{item.subject}</strong>
          <span className="mt-1 block text-xs">{item.user.name} · {labels[item.status]}</span>
          {staff && inbox!=='mine' && <span className="block text-xs text-emerald-700">{item.assignee?.name || 'Chưa phân công'}</span>}
          <span className="text-xs text-slate-500">{date(item.updatedAt)}</span>
        </button>)}
        {(page > 1 || list?.more) && <div className="flex items-center justify-between">
          <button disabled={page === 1 || busy} onClick={() => setPage(page - 1)}>Trước</button>{page}
          <button disabled={!list?.more || busy} onClick={() => setPage(page + 1)}>Sau</button>
        </div>}
      </section>
      <section className="card min-w-0 space-y-4">
        {selected ? ticket?.id === selected ? <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="min-w-0 break-words text-lg font-bold">{ticket.subject}</h2>
            <button className="btn-secondary" disabled={busy} onClick={() => submit({ closed: ticket.status !== 'closed' })}>
              {ticket.status === 'closed' ? 'Mở lại' : 'Đóng yêu cầu'}
            </button>
          </div>
          {managing && team && ticket.status!=='closed' && <form key={ticket.id+'-'+ticket.assigneeId} className="space-y-2 rounded-xl bg-emerald-50 p-4 text-emerald-950" onSubmit={assign}>
            <label className="block text-sm font-semibold">Người phụ trách
              <select name="assigneeId" className="input mt-2 text-slate-900" defaultValue={ticket.assigneeId || ''}>
                <option value="">Chưa phân công</option>
                {team.staff.filter(p=>p.id!==ticket.userId).map(person=><option key={person.id} value={person.id}>{person.name} · {person.email} ({person.workload})</option>)}
              </select>
            </label>
            <button className="btn-primary" disabled={busy}>Lưu phân công</button>
          </form>}
          {staff && !managing && ticket.assignee && <p className="text-sm">Phụ trách · {ticket.assignee.name}</p>}
          {ticket.messages.map(msg => <article key={msg.id} className={'rounded-2xl p-4 ' + (msg.fromStaff ? 'bg-emerald-50 text-emerald-950' : 'bg-slate-100 text-slate-900')}>
            <small>{msg.fromStaff ? 'Hỗ trợ SafeSpend' : 'Người gửi'} · {date(msg.createdAt)}</small>
            <p className="mt-1 whitespace-pre-wrap break-words">{msg.text}</p>
          </article>)}
        </> : <p>Đang tải yêu cầu…</p> : <h2 className="text-lg font-bold">{inbox !== 'mine' ? 'Chọn yêu cầu để xử lý' : 'Bạn cần hỗ trợ gì?'}</h2>}
        {((!selected && inbox === 'mine') || (selected && ticket?.id === selected && ticket.status !== 'closed')) &&
          <form key={selected} className="space-y-3" onSubmit={e => { e.preventDefault(); submit(Object.fromEntries(new FormData(e.currentTarget))); }}>
            {!selected && <input name="subject" className="input" required maxLength={150} placeholder="Tiêu đề yêu cầu" aria-label="Tiêu đề" />}
            <textarea name="text" className="input min-h-32" required maxLength={3000} placeholder="Viết nội dung…" aria-label="Nội dung" />
            <p className="text-xs text-slate-500">Không gửi mật khẩu, mã OTP hay thông tin thẻ ngân hàng.</p>
            <button className="btn-primary" disabled={busy}><Send size={16} />{selected ? 'Trả lời' : 'Gửi yêu cầu'}</button>
          </form>}
      </section>
    </div>
  </div>;
}
