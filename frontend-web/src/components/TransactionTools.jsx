import { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Mic, Trash2, X, RotateCcw } from 'lucide-react';
import { api } from '../services/api';
import { voiceRows, readStatement } from '../utils/importTransactions';

const money = n => Number(n).toLocaleString('vi-VN') + ' ₫';
const date = value => new Date(value).toLocaleDateString('vi-VN');
const modes = [['voice', 'Giọng nói', Mic], ['file', 'Nhập sao kê', FileSpreadsheet], ['trash', 'Thùng rác', Trash2]];

export async function saveTransaction(payload) {
  try {
    return (await api.post('/transactions', payload)).data;
  } catch (err) {
    const data = err.response?.data;
    if (data?.code !== 'TRANSACTION_RISK_CONFIRMATION_REQUIRED') throw err;
    const details = data.risk.signals.map(item => '• ' + item.message).join('\n');
    if (!window.confirm([payload.note, money(payload.amount), details, 'Bạn đã kiểm tra và vẫn muốn lưu giao dịch này?'].join('\n'))) return null;
    return (await api.post('/transactions', { ...payload, riskAcknowledged: true })).data;
  }
}

function Trash({ wallets, reload }) {
  const [records, setRecords] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get('/trash').then(({ data }) => setRecords(data)).catch(() => setError('Không thể tải thùng rác.'));
  }, []);
  async function change(row, restore) {
    if (!window.confirm(restore ? 'Khôi phục giao dịch và cập nhật lại số dư ví gốc?' : 'Xóa vĩnh viễn giao dịch này? Không thể hoàn tác.')) return;
    setBusy(true); setError('');
    try {
      if (restore) await api.post('/trash/' + row.id + '/restore');
      else await api.delete('/trash/' + row.id);
      setRecords(old => old.filter(item => item.id !== row.id));
      if (restore) await reload();
    } catch (e) { setError(e.response?.data?.message || 'Chưa cập nhật được thùng rác.'); }
    finally { setBusy(false); }
  }
  return <section className="card mt-4 space-y-3 text-sm">
    <h2 className="text-lg font-bold">Thùng rác giao dịch</h2>
    <p>Giao dịch được giữ 30 ngày từ khi xóa. Khôi phục sẽ cộng lại khoản thu hoặc trừ lại khoản chi.</p>
    {error && <p className="text-rose-600" role="alert">{error}</p>}
    {!records && !error && <p>Đang tải…</p>}
    {!records?.length && records && <p className="text-slate-500">Thùng rác đang trống.</p>}
    {records?.map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3">
      <div className="min-w-0 break-words"><b>{row.note || row.merchant || 'Giao dịch'} · {row.type === 'income' ? '+' : '−'}{money(row.amount)}</b>
        <p>{date(row.date)} · {wallets.find(w => w.id === row.walletId)?.name || 'Ví đã xóa'}</p>
        <p className="text-xs text-slate-500">Hết hạn {new Date(row.expiresAt).toLocaleString('vi-VN')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" disabled={busy} onClick={() => change(row, true)}><RotateCcw size={15} />Khôi phục</button>
        <button className="p-2 text-rose-600" disabled={busy} onClick={() => change(row, false)}>Xóa vĩnh viễn</button>
      </div>
    </div>)}
  </section>;
}

function Dictation({ preview }) {
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const current = useRef(null);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  useEffect(() => () => {
    const mic = current.current;
    if (mic) { mic.onresult = mic.onend = mic.onerror = null; mic.abort(); }
  }, []);
  function speak() {
    if (listening) { current.current.stop(); return; }
    setError('');
    try {
      const mic = new Recognition();
      current.current = mic;
      mic.lang = 'vi-VN';
      mic.onresult = e => setText(previous => [previous, e.results[0][0].transcript].filter(Boolean).join(', '));
      mic.onend = () => setListening(false);
      mic.onerror = () => { setListening(false); setError('Không nhận được giọng nói. Kiểm tra quyền micro hoặc nhập bằng bàn phím.'); };
      mic.start(); setListening(true);
    } catch { setError('Không mở được micro. Hãy nhập nội dung bên dưới.'); }
  }
  return <div className="space-y-3">
    <h2 className="font-bold">Nhập nhanh bằng giọng nói</h2>
    <p className="text-sm text-slate-500">{Recognition ? 'Trình duyệt có thể gửi âm thanh đến dịch vụ nhận dạng giọng nói. Chỉ đọc nội dung và số tiền.' : 'Trình duyệt này chưa hỗ trợ giọng nói. Bạn có thể gõ hoặc dùng micro trên bàn phím.'}</p>
    <textarea aria-label="Nội dung giọng nói" className="input" maxLength={1500} placeholder="Ăn sáng 30 nghìn, đổ xăng 50 nghìn" value={text} onChange={e => setText(e.target.value)} />
    <div className="flex flex-wrap gap-2">{Recognition && <button className="btn-secondary" onClick={speak}><Mic size={16} />{listening ? 'Dừng nghe' : 'Bắt đầu nói'}</button>}
      <button className="btn-primary" disabled={listening || !text.trim()} onClick={() => preview(text)}>Xem trước</button>
    </div>
    {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
  </div>;
}

export default function TransactionTools({ categories, wallets, reload }) {
  const [mode, setMode] = useState('');
  const [rows, setRows] = useState([]);
  const [wallet, setWallet] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const eligible = wallets.filter(w => !w.currency || w.currency === 'VND');
  const walletId = wallet || eligible[0]?.id || '';
  function clear() { setRows([]); setError(''); setNotice(''); }
  function switchMode(id) {
    if (rows.length && !window.confirm('Bỏ các dòng chưa lưu?')) return;
    clear(); setMode(id === mode ? '' : id);
  }
  async function upload(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    clear(); setBusy(true);
    try { setRows(await readStatement(file, categories)); }
    catch (err) { setError(err.message || 'Không đọc được tệp.'); }
    finally { setBusy(false); }
  }
  const edit = (index, patch) => setRows(old => old.map((r, i) => i === index ? { ...r, ...patch } : r));
  async function save(e) {
    e.preventDefault();
    if (busy || !walletId || !rows.length) return;
    if (!window.confirm('Lưu ' + rows.length + ' giao dịch theo thứ tự hiển thị?')) return;
    setBusy(true); setError(''); setNotice('');
    let saved = 0;
    try {
      for (const row of rows) {
        const result = await saveTransaction({
          walletId, type: row.type, categoryId: row.categoryId || null, amount: Number(row.amount),
          note: row.note, date: new Date(row.date).toISOString()
        });
        if (!result) { setError('Đã dừng theo yêu cầu. Các dòng còn lại chưa được lưu.'); break; }
        saved++;
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Mất kết nối. Kiểm tra lịch sử giao dịch trước khi thử lại.');
    } finally {
      setRows(old => old.slice(saved));
      setNotice('Đã lưu ' + saved + '/' + rows.length + ' giao dịch.');
      if (saved) await reload();
      setBusy(false);
    }
  }

  return <>
    <div className="mt-4 flex flex-wrap gap-2">
      {modes.map(([id, title, Icon]) => <button key={id} disabled={busy} type="button" className={mode === id ? 'btn-primary' : 'btn-secondary'}
        aria-expanded={mode === id} onClick={() => switchMode(id)}><Icon size={16} />{title}</button>)}
    </div>
    {mode === 'trash' && <Trash wallets={wallets} reload={reload} />}
    {(mode === 'voice' || mode === 'file') && <section className="card mt-4 min-w-0 space-y-4">
      {notice && <p role="status" className="text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      {!rows.length && (mode === 'voice' ? <Dictation preview={text => { clear(); setRows(voiceRows(text, categories)); }} /> :
        <div className="space-y-3 text-sm">
          <h2 className="font-bold">Nhập sao kê VND</h2>
          <p>Chọn CSV UTF-8 hoặc Excel .xlsx, tối đa 5 MB và 200 dòng. Tệp được đọc trên thiết bị. Chỉ các giao dịch bạn xác nhận mới được gửi lên máy chủ.</p>
          <p>Dùng các cột Ngày, Nội dung, Số tiền. Số âm là chi, số dương là thu. Bạn cũng có thể dùng hai cột Ghi nợ và Ghi có.</p>
          <a download="sao-ke-mau.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent('\uFEFFNgày,Nội dung,Số tiền\n01/09/2026,Lương,5000000\n02/09/2026,Đổ xăng,-50000\n')} className="block font-semibold text-emerald-700 underline">Tải CSV mẫu</a>
          <input className="block max-w-full" type="file" aria-label="Tệp sao kê" accept=".xlsx,.csv" disabled={busy} onChange={upload} />
        </div>)}
      {rows.length > 0 && <form onSubmit={save}>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <h2 className="font-bold">Kiểm tra {rows.length} giao dịch trước khi lưu</h2>
          <label className="block text-sm">Ví nhận giao dịch
            <select className="input mt-1" required value={walletId} onChange={e => setWallet(e.target.value)}>
              {!eligible.length && <option value="">Hãy tạo ví VND trước</option>}
              {eligible.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
          <div className="max-h-[55vh] space-y-3 overflow-auto">
            {rows.map((row, i) => <div key={i} className="grid min-w-0 grid-cols-2 gap-2 rounded-xl border p-3 sm:grid-cols-3">
              <input aria-label="Ngày" type="date" className="input min-w-0" required value={row.date} onChange={e => edit(i, { date: e.target.value })} />
              <select aria-label="Thu chi" className="input" required value={row.type} onChange={e => edit(i, { type: e.target.value, categoryId: '' })}>
                <option value="">Chọn loại</option><option value="expense">Chi</option><option value="income">Thu</option>
              </select>
              <input aria-label="Số tiền" className="input" type="number" min="1" max="9999999999999" required placeholder="Số tiền" value={row.amount} onChange={e => edit(i, { amount: e.target.value })} />
              <select aria-label="Danh mục" className="input" value={row.categoryId} onChange={e => edit(i, { categoryId: e.target.value })}>
                <option value="">Chưa phân loại</option>{categories.filter(c => c.type === row.type).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <div className="col-span-2 flex min-w-0 items-center gap-2">
                <input aria-label="Ghi chú" className="input min-w-0" placeholder="Nội dung" maxLength={500} value={row.note} onChange={e => edit(i, { note: e.target.value })} />
                <button type="button" className="p-2 text-rose-600" aria-label={'Bỏ dòng ' + (i + 1)} onClick={() => setRows(rows.filter((_, j) => i !== j))}><X size={18} /></button>
              </div>
            </div>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <button disabled={!walletId} className="btn-primary">{busy ? 'Đang lưu…' : 'Lưu ' + rows.length + ' giao dịch'}</button>
            <button type="button" className="btn-secondary" onClick={clear}>Bỏ bản xem trước</button>
          </div>
        </fieldset>
      </form>}
    </section>}
  </>;
}
