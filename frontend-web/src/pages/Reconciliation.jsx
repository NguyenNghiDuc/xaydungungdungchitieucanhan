import { useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { api } from '../services/api';
import { useFinanceResource, financeError } from '../services/useFinanceResource';
import { usePrivateMoney } from '../contexts/Privacy';
import { formatWalletMoney } from '../utils/walletTransfer';
import { maxWalletAmount, walletDifference } from '../utils/financePartFour';
import { FinancePage, Feedback, ResourceState, SectionHeader, Stat, Field, ListEmpty } from '../components/FinancePartFourUI';

export default function Reconciliation() {
  const money = usePrivateMoney(formatWalletMoney);
  const [page, setPage] = useState(1);
  const wallets = useFinanceResource('/wallets');
  const history = useFinanceResource('/reconciliations?page=' + page);
  const [selected, setSelected] = useState('');
  const [actual, setActual] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  const items = wallets.value || [];
  const wallet = items.find(item => item.id === selected) || items[0];
  const delta = actual === '' || !wallet ? null : walletDifference(actual, wallet.balance);
  const disabled = busy || wallets.loading || !!wallets.error || !wallet;
  async function record(event) {
    event.preventDefault();
    if (disabled || lock.current || actual.trim() === '') return;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    try {
      await api.post('/reconciliations', { walletId: wallet.id, actualBalance: Number(actual), expectedBalance: Number(wallet.balance), expectedCurrency: wallet.currency, note });
      setActual(''); setNote(''); setMessage('Đã lưu kết quả đối soát. Số dư ví được giữ nguyên.');
      if (page === 1) await history.refresh(); else setPage(1);
    } catch (err) {
      setError(financeError(err));
      if (err.response?.status === 409) await wallets.refresh();
    } finally { lock.current = false; setBusy(false); }
  }
  const pages = Math.max(1, Math.ceil((history.value?.total || 0) / (history.value?.limit || 30)));
  return <FinancePage title="Đối soát số dư ví" description="So sánh số dư SafeSpend với số dư hiện tại trên sao kê hoặc ứng dụng ngân hàng." backTo="/wallets" backLabel="Quay lại ví tiền">
    <section className="card space-y-4">
      <SectionHeader title="Đối chiếu số dư" refresh={wallets.refresh} busy={wallets.loading || busy}/>
      <ResourceState resource={wallets}/>
      {!items.length && <ListEmpty resource={wallets}>Hãy tạo ví ở mục Ví tiền trước khi đối soát.</ListEmpty>}
      <form onSubmit={record} className="space-y-4">
        <div className="finance-form-grid">
          <Field label="Ví cần đối soát"><select className="input" value={wallet?.id || ''} disabled={disabled} required onChange={event => { setSelected(event.target.value); setActual(''); setError(''); }}>
            <option value="" disabled>Chọn ví</option>{items.map(item => <option key={item.id} value={item.id}>{item.name} · {item.currency}</option>)}
          </select></Field>
          <Field label={'Số dư thực tế (' + (wallet?.currency || 'VND') + ')'}><input className="input" type="number" step="0.01" min={-maxWalletAmount} max={maxWalletAmount} value={actual} onChange={event => setActual(event.target.value)} disabled={disabled} required placeholder="Theo sao kê hiện tại"/></Field>
          <Field label="Ghi chú (không bắt buộc)" wide><input className="input" maxLength={300} value={note} onChange={event => setNote(event.target.value)} disabled={disabled} placeholder="Ví dụ: Đối chiếu số dư cuối ngày hôm nay"/></Field>
        </div>
        <div className="finance-stat-grid">
          <Stat label="Số dư đang theo dõi" value={wallet ? money(wallet.balance, wallet.currency) : '—'}/>
          <Stat label="Chênh lệch (thực tế − SafeSpend)" value={delta === null ? '—' : money(delta, wallet.currency)} tone={delta === null ? '' : delta === 0 ? 'finance-positive' : 'finance-negative'}/>
        </div>
        {delta !== null && <p className="finance-hint">{delta === 0 ? <CheckCircle2 size={17}/> : <AlertTriangle size={17}/>} {delta === 0 ? 'Số dư khớp.' : 'Số dư không khớp. Kiểm tra giao dịch thiếu hoặc ghi trùng trước khi điều chỉnh.'}</p>}
        <p className="text-xs text-slate-500">Dùng số dư thực tế tại thời điểm đối chiếu; không dùng số dư của một ngày cũ. Chỉ lưu kết quả, không tự cộng hoặc trừ tiền.</p>
        <Feedback error={error} message={message}/>
        <button className="btn-primary" disabled={disabled || actual === ''}>{busy ? 'Đang lưu…' : 'Lưu đối soát'}</button>
      </form>
    </section>
    <section className="card space-y-4">
      <SectionHeader title="Lịch sử đối soát" refresh={history.refresh} busy={history.loading || busy}/>
      <ResourceState resource={history}/>
      {history.value?.items.map(row => <article className="finance-record" key={row.id}>
        <div className="finance-section-head"><div><h3 className="font-semibold">{row.walletName} · {row.currency}</h3><p className="text-xs text-slate-500">{new Date(row.createdAt).toLocaleString('vi-VN')}{!row.walletId && ' · Ví đã xóa'}</p></div><span className={'finance-badge ' + (row.difference === 0 ? 'finance-positive' : 'finance-negative')}>{row.difference === 0 ? 'Khớp' : 'Có chênh lệch'}</span></div>
        <div className="finance-stat-grid"><Stat label="SafeSpend" value={money(row.recordedBalance, row.currency)}/><Stat label="Thực tế" value={money(row.actualBalance, row.currency)}/><Stat label="Chênh lệch" value={money(row.difference, row.currency)}/></div>
        {row.note && <p className="text-sm text-slate-500">{row.note}</p>}
      </article>)}
      {!history.value?.items.length && <ListEmpty resource={history}>Chưa ghi nhận lần đối soát nào.</ListEmpty>}
      {pages > 1 && <div className="finance-actions"><button className="btn-secondary" disabled={page <= 1 || history.loading} onClick={() => setPage(page - 1)}>Trước</button><span>Trang {page}/{pages}</span><button className="btn-secondary" disabled={page >= pages || history.loading} onClick={() => setPage(page + 1)}>Sau</button></div>}
    </section>
  </FinancePage>;
}
