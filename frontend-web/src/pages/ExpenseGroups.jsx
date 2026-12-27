import { useEffect, useState } from 'react';
import { Plus, Users, Wallet } from 'lucide-react';
import { api } from '../services/api';
import { usePrivateMoney } from '../contexts/Privacy';
import PaymentQR from '../components/PaymentQR';
import '../styles/ExpenseGroups.css';

const roles = { viewer: 'Chỉ xem', contributor: 'Xem và góp quỹ', editor: 'Ghi thu chi' };
const format = value => Number(value).toLocaleString('vi-VN') + ' ₫';
const answer = (id, accepted) => api.patch('/expense-groups/invitations/' + id, { accepted });

function SharedWallet({ group, run, busy }) {
  const money = usePrivateMoney(format);
  const role = group.isOwner ? 'editor' : group.members.find(m => m.isMe)?.role;
  const url = '/expense-groups/' + group.id;
  const invite = (member, email) => api.put(url + '/members/' + member.id, { email });
  return <>
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold"><Wallet size={19} />{group.name} · Ví chung</h2>
        <strong className="text-xl text-emerald-700">{money(group.balance)}</strong>
      </div>
      <p className="text-sm text-slate-500">Sổ thu chi của nhóm tính bằng đồng. Ghi sổ ở đây không làm thay đổi ví cá nhân hay các khoản chia hóa đơn.</p>
      {group.isFamily && <div className="grid grid-cols-2 gap-2 rounded-xl bg-emerald-50 p-4 text-sm">
        <div>Góp tháng này<strong className="block text-emerald-700">{money(group.month.income || 0)}</strong></div>
        <div>Chi tháng này<strong className="block text-rose-600">{money(group.month.expense || 0)}</strong></div>
      </div>}
      {role === 'viewer' ? <p className="text-sm font-medium">Bạn có quyền xem sổ gia đình.</p> :
      <form className="grid gap-2 sm:grid-cols-2"  onSubmit={e => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = Object.fromEntries(new FormData(form));
        run(async () => { await api.post(url + '/entries', data); form.reset(); });
      }}>
        <select className="input" name="type" aria-label="Loại ghi sổ"><option value="income">Góp quỹ</option>{role === 'editor' && <option value="expense">Chi từ quỹ</option>}</select>
        <input className="input" name="amount" type="number" min="1" required placeholder="Số tiền vào hoặc ra" />
        <input className="input" name="note" maxLength={255} required placeholder="Nội dung ghi sổ" />
        <button disabled={busy} className="btn-primary">Ghi vào ví chung</button>
      </form>}
      <div className="max-h-56 overflow-auto">{group.entries.map(entry => <div key={entry.id} className="flex flex-wrap justify-between gap-2 border-t py-2 text-sm">
        <div className="min-w-0 break-words">{entry.note}<small className="block text-slate-500">{entry.actor} · {new Date(entry.createdAt).toLocaleString('vi-VN')}</small></div>
        <strong className={entry.type === 'income' ? 'text-emerald-700' : 'text-rose-600'}>{entry.type === 'income' ? '+' : '−'}{money(entry.amount)}</strong>
      </div>)}</div>
      <details><summary className="cursor-pointer font-semibold">Thành viên và quyền truy cập</summary>
        <p className="my-2 text-sm text-slate-500">{group.isFamily ? 'Thành viên mới chỉ có quyền xem. Chủ ví có thể cấp quyền bên dưới.' : 'Thành viên được xem lịch sử nhóm và ghi thu chi.'} Chỉ chủ nhóm quản lý hóa đơn và xác nhận thanh toán.</p>
        {group.isFamily && group.isOwner && <form className="mb-2 flex gap-2" onSubmit={e => {
          e.preventDefault();
          const form = e.currentTarget;
          const name = form.elements.member.value;
          run(async () => { await api.post(url + '/members', { name }); form.reset(); });
        }}><input className="input min-w-0" required name="member" maxLength={80} placeholder="Tên thành viên mới" />
          <button disabled={busy} className="btn-secondary">Thêm</button></form>}
        {group.members.map(m => <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
          <span>{m.name} · {m.accepted && m.linked ? 'Đã tham gia' : m.linked ? 'Đang chờ' : 'Chưa liên kết'}</span>
          {group.isFamily && (group.isOwner ?
            <select className="input max-w-48" disabled={busy} value={m.role} aria-label={'Quyền của ' + m.name}
              onChange={e => { const role = e.target.value; run(() => api.patch(url + '/members/' + m.id + '/role', { role })); }}>
              {Object.entries(roles).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
            </select> : <span>{roles[m.role]}</span>)}
          {group.isOwner && (m.linked ?
            <button disabled={busy} className="text-rose-600" onClick={() => window.confirm('Thu hồi lời mời hoặc quyền truy cập của ' + m.name + '?') && run(() => invite(m, null))}>Thu hồi</button> :
            <form className="flex min-w-0 gap-2" onSubmit={e => {
              e.preventDefault();
              const email = e.currentTarget.elements.email.value.trim();
              if (window.confirm('Cho phép ' + email + ' tham gia với quyền ' + roles[m.role] + '?')) run(() => invite(m, email));
            }}><input name="email" type="email" required className="input min-w-0" aria-label={'Mời ' + m.name} placeholder="Email SafeSpend" />
              <button disabled={busy} className="btn-secondary">Mời</button></form>)}
          {m.isMe && <button disabled={busy} className="text-rose-600" onClick={() => window.confirm('Rời nhóm này?') && run(() => answer(m.id, false))}>Rời nhóm</button>}
        </div>)}
      </details>
    </section>
    <section className="card">
      <h2 className="mb-3 font-bold">Đối soát hóa đơn</h2>
      <div className="grid gap-2 sm:grid-cols-2">{group.balances.map(b => <div key={b.member.id} className="rounded-xl border p-3">
        <p className="text-sm">{b.member.name}</p>
        <b className={b.balance >= 0 ? 'text-emerald-700' : 'text-rose-600'}>{b.balance >= 0 ? 'Được nhận ' : 'Cần trả '}{money(Math.abs(b.balance))}</b>
      </div>)}</div>
    </section>
  </>;
}

function Split({ group, run, busy }) {
  const [amount, setAmount] = useState('');
  const [shares, setShares] = useState({});
  function divide() {
    const size = group.members.length;
    setShares(Object.fromEntries(group.members.map((m, i) =>
      [m.id, Math.floor(Number(amount) / size) + Number(i < Number(amount) % size)])));
  }
  function add(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    data.shares = group.members.map(m => ({ memberId: m.id, amount: Number(shares[m.id] || 0) })).filter(s => s.amount > 0);
    run(async () => {
      await api.post('/expense-groups/' + group.id + '/expenses', data);
      form.reset(); setAmount(''); setShares({});
    });
  }
  return <form className="card space-y-3" onSubmit={add}>
    <h2 className="font-bold">Thêm khoản chi</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <input className="input" name="title" maxLength={120} required placeholder="Nội dung hóa đơn" />
      <input className="input" name="amount" type="number" min="1" required placeholder="Tổng tiền" value={amount} onChange={e => setAmount(e.target.value)} />
      <select className="input" name="paidById" aria-label="Người thanh toán" required>
        <option value="">Ai đã thanh toán?</option>{group.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <button type="button" onClick={divide} className="btn-secondary" disabled={!(Number(amount) > 0)}>Chia đều</button>
      {group.members.map(m => <label key={m.id} className="text-sm">{m.name}
        <input className="input mt-1" type="number" min="0" value={shares[m.id] ?? ''} required
          onChange={e => setShares({ ...shares, [m.id]: e.target.value })} /></label>)}
    </div>
    <button disabled={busy} className="btn-primary">Lưu khoản chi</button>
  </form>;
}

export default function ExpenseGroups({ family = false }) {
  const [groups, setGroups] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [selected, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const group = groups.find(g => g.id === selected) || groups[0];
  async function run(action) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (action) await action();
      const [list, invites] = await Promise.all([api.get('/expense-groups', { params: { family } }), api.get('/expense-groups/invitations')]);
      setGroups(list.data); setInvitations(invites.data.filter(m => m.group.isFamily === family));
    } catch (e) { setError(e.response?.data?.message || 'Không cập nhật được nhóm. Vui lòng tải lại.'); }
    finally { setBusy(false); }
  }
  useEffect(() => { run(); }, []);
  function create(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { name, members } = Object.fromEntries(new FormData(form));
    run(async () => {
      const { data } = await api.post('/expense-groups', { name, isFamily: family, members: members.split(',').map(s => s.trim()).filter(Boolean) });
      select(data.id); form.reset();
    });
  }
  return <div className="page-expensegroups space-y-5">
    <header className="flex items-center justify-between gap-2"><h1 className="text-2xl font-bold">{family ? 'Ví gia đình' : 'Chi tiêu nhóm'}</h1>
      <button className="btn-secondary" disabled={busy} onClick={() => run()}>Làm mới</button>
    </header>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {invitations.map(m => <div key={m.id} className="card flex flex-wrap items-center gap-3">
      <p>{m.group.owner.name} mời bạn vào nhóm <b>{m.group.name}</b> với tên {m.name}{family && ' · ' + roles[m.role]}.</p>
      <button className="btn-primary" disabled={busy} onClick={() => run(() => answer(m.id, true))}>Tham gia</button>
      <button className="btn-secondary" disabled={busy} onClick={() => run(() => answer(m.id, false))}>Từ chối</button>
    </div>)}
    <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
      <section className="min-w-0 space-y-4">
        <form className="card space-y-3" onSubmit={create}>
          <h2 className="font-bold">{family ? 'Tạo ví gia đình' : 'Tạo nhóm'}</h2>
          <input className="input" name="name" maxLength={100} required placeholder={family ? 'Tên gia đình' : 'Tên nhóm'} />
          <label className="block text-sm">Thành viên, cách nhau bằng dấu phẩy
            <input className="input mt-1" name="members" required placeholder="Duy, Đức, Minh" /></label>
          <button className="btn-primary w-full" disabled={busy}><Plus size={16} />{family ? 'Tạo ví gia đình' : 'Tạo nhóm'}</button>
        </form>
        <div className="card"><h2 className="mb-3 font-bold">Nhóm của bạn</h2>
          {groups.map(g => <button key={g.id} disabled={busy} onClick={() => select(g.id)}
            className={'mb-2 flex w-full items-center gap-2 rounded-xl p-3 text-left text-sm ' + (group.id === g.id ? 'bg-emerald-50 text-emerald-700' : '')}><Users size={17} />{g.name}</button>)}
        </div>
      </section>
      <section className="min-w-0 space-y-4 break-words" key={group?.id}>
        {group ? <>
          <SharedWallet group={group} run={run} busy={busy} />
          {group.isOwner && <Split group={group} run={run} busy={busy} />}
          <div className="card"><h2 className="font-bold">Lịch sử chia tiền</h2>
            {group.expenses.map(item => <div key={item.id} className="border-b py-3 last:border-0">
              <div className="flex justify-between gap-2"><b>{item.title}</b><b>{format(item.amount)}</b></div>
              <p className="text-xs text-slate-500">{item.paidBy.name} đã thanh toán</p>
              {item.shares.map(s => <div key={s.id} className="mt-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{s.member.name} · {format(s.amount)}</span>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={s.isPaid} disabled={busy || !group.isOwner || s.memberId === item.paidById}
                      onChange={e => { const isPaid = e.target.checked; run(() => api.patch('/expense-groups/' + group.id + '/shares/' + s.id + '/paid', { isPaid })); }} />Đã trả
                  </label>
                </div>
                {!s.isPaid && <PaymentQR amount={s.amount} name={item.paidBy.name} />}
              </div>)}
            </div>)}
          </div>
        </> : <div className="card py-16 text-center text-sm text-slate-500">{family ? 'Tạo ví và mở mục Thành viên để mời người thân bằng email.' : 'Tạo hoặc chọn một nhóm để bắt đầu chia hóa đơn.'}</div>}
      </section>
    </div>
  </div>;
}
