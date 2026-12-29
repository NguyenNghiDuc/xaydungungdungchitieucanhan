import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { api } from '../services/api';
import { financeError } from '../services/useFinanceResource';
import { defaultLayout, widgetLabels, moveWidget } from '../utils/financePartFour';
import { Dialog } from './TransactionEditor';

export default function DashboardPreferences({ initial, onClose, onSaved }) {
  const [draft, setDraft] = useState({ ...initial, widgets: [...initial.widgets] });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lock = useRef(false);
  const toggle = key => setDraft(current => ({ ...current, widgets: current.widgets.includes(key) ? current.widgets.filter(item => item !== key) : [...current.widgets, key] }));
  const move = (key, offset) => setDraft(current => ({ ...current, widgets: moveWidget(current.widgets, key, offset) }));
  const ordered = [...draft.widgets, ...Object.keys(widgetLabels).filter(key => !draft.widgets.includes(key))];
  async function save(event) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { const { data } = await api.put('/dashboard/preferences', draft); onSaved(data); }
    catch (err) { setError(financeError(err)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Dialog title="Tùy chỉnh tổng quan" busy={busy} onClose={onClose}>
    <form onSubmit={save} className="space-y-4">
      <p className="text-sm text-slate-500">Chọn tiện ích muốn xem và dùng mũi tên để đổi thứ tự. Ba thẻ số dư, thu và chi luôn hiển thị.</p>
      <div className="space-y-2">
        {ordered.map(key => {
          const index = draft.widgets.indexOf(key), enabled = index >= 0;
          return <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-2" key={key}>
            <label className="flex min-w-0 items-center gap-2 text-sm"><input type="checkbox" checked={enabled} disabled={busy} onChange={() => toggle(key)}/>{widgetLabels[key]}</label>
            <div className="flex shrink-0 gap-1">
              <button type="button" disabled={busy || index <= 0} className="btn-secondary !px-2" aria-label={'Đưa ' + widgetLabels[key] + ' lên'} onClick={() => move(key,-1)}><ArrowUp size={15}/></button>
              <button type="button" disabled={busy || !enabled || index >= draft.widgets.length - 1} className="btn-secondary !px-2" aria-label={'Đưa ' + widgetLabels[key] + ' xuống'} onClick={() => move(key,1)}><ArrowDown size={15}/></button>
            </div>
          </div>;
        })}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold">Biểu đồ danh mục<select className="input mt-1" disabled={busy} value={draft.categoryChart} onChange={e => setDraft({...draft, categoryChart:e.target.value})}><option value="donut">Biểu đồ vòng</option><option value="bar">Biểu đồ thanh</option></select></label>
        <label className="text-sm font-semibold">Biểu đồ thu chi<select className="input mt-1" disabled={busy} value={draft.flowChart} onChange={e => setDraft({...draft, flowChart:e.target.value})}><option value="bar">Biểu đồ cột</option><option value="horizontal">Biểu đồ thanh ngang</option></select></label>
      </div>
      {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary mr-auto" disabled={busy} onClick={() => setDraft({...defaultLayout,widgets:[...defaultLayout.widgets]})}>Khôi phục mặc định</button><button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>Hủy</button><button className="btn-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu bố cục'}</button></div>
    </form>
  </Dialog>;
}
