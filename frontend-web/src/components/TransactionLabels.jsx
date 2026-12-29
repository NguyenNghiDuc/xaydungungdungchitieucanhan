import { useRef, useState } from 'react';
import { api } from '../services/api';
import { financeError } from '../services/useFinanceResource';
import { normalizeLabels } from '../utils/financePartFour';
import { Dialog } from './TransactionEditor';

export default function TransactionLabels({ row, available, onClose, onSaved }) {
  const [text, setText] = useState((row.labels || []).map(label => label.name).join(', '));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const values = normalizeLabels(text);
  const invalid = values.length > 10 || values.some(name => name.length > 40 || /\p{Cc}/u.test(name));
  const append = name => {
    if (!values.includes(name) && values.length < 10) setText([...values, name].join(', '));
  };
  async function save(event) {
    event.preventDefault();
    if (invalid || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await api.put('/transactions/' + row.id + '/labels', { labels: values }); onSaved(); }
    catch (err) { setError(financeError(err)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Dialog title="Gắn thẻ giao dịch" busy={busy} onClose={onClose}>
    <form onSubmit={save} className="space-y-4">
      <p className="text-sm break-words font-semibold">{row.merchant || row.note || 'Giao dịch'}</p>
      <label className="block text-sm font-semibold">Thẻ (cách nhau bằng dấu phẩy)<textarea className="input mt-2" rows={3} maxLength={500} autoFocus disabled={busy} value={text} onChange={e => setText(e.target.value)} placeholder="Ví dụ: đi du lịch, học tập, công việc"/></label>
      <div className="flex flex-wrap gap-2">{values.map(name => <button type="button" disabled={busy} key={name} className="rounded-full bg-emerald-50 text-emerald-800 px-3 py-1 text-sm break-all" onClick={() => setText(values.filter(value => value !== name).join(', '))}>{name} ×</button>)}</div>
      <p className="text-xs text-slate-500">{values.length}/10 thẻ · Mỗi thẻ tối đa 40 ký tự. Để trống nếu muốn xóa toàn bộ thẻ.</p>
      {!!available.length && <div><p className="text-sm font-semibold">Thẻ đã dùng</p><div className="flex flex-wrap gap-2 mt-2">{available.filter(name => !values.includes(name)).slice(0,30).map(name => <button type="button" className="btn-secondary" key={name} disabled={busy || values.length >= 10} onClick={() => append(name)}>{name}</button>)}</div></div>}
      {(invalid || error) && <p role="alert" className="text-sm text-rose-600">{invalid ? 'Tối đa 10 thẻ, mỗi thẻ không vượt quá 40 ký tự.' : error}</p>}
      <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>Hủy</button><button className="btn-primary" disabled={busy || invalid}>{busy ? 'Đang lưu…' : 'Lưu thẻ'}</button></div>
    </form>
  </Dialog>;
}
